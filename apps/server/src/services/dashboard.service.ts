import type {
  CategoryBreakdown,
  FullDashboardData,
  MonthTrend,
  PropertyCost,
} from '@workspace/types';
import { format, getDate, startOfMonth, subMonths } from 'date-fns';
import { and, asc, eq, gte, inArray } from 'drizzle-orm';

import {
  type CostBreakdown,
  type ReadingValues,
  readingCosts,
  type TariffRates,
  tariffForDate,
} from '../calculations/reading-cost';
import { db } from '../db';
import { properties, propertyMembers, readings, tariffs } from '../db/schema';
import { getCostsByReading } from './service-model.service';

// --- Database Interfaces / Інтерфейси даних з БД ---
interface DatabaseTariff extends TariffRates {
  start_date: string;
}

interface DatabaseReading extends ReadingValues {
  id?: string;
  date: string;
}

interface DatabaseProperty {
  id: string;
  name: string;
  electricity_type: 'single' | 'double';
  readings: DatabaseReading[];
  tariffs: DatabaseTariff[];
  /** Money per reading id from the services model; readings not in it use the old calculation. */
  costs?: ReadonlyMap<string, CostBreakdown>;
}

// --- Helpers: dates & defaults / Допоміжні: дати та дефолти ---

/**
 * EN: Threshold for "Accounting Month" (1st-5th belongs to prev month).
 * UA: Поріг для "Розрахункового місяця" (1-5 число відноситься до попереднього місяця).
 */
const getLogicalMonthKey = (date: Date): string => {
  const day = getDate(date);
  if (day <= 5) return format(subMonths(date, 1), 'yyyy-MM');
  return format(date, 'yyyy-MM');
};

const DEFAULT_STATS: CategoryBreakdown & { total: number } = {
  water: 0,
  gas: 0,
  electricity: 0,
  fixed: 0,
  total: 0,
};

// --- Aggregation helpers / Допоміжні для агрегації ---

/** UA: Додає витрати одного періоду до monthlyStats і до списку витрат по об'єктах. EN: Adds one period's costs to monthlyStats and propertyCostsByMonth. */
const accumulateReadingCosts = (
  logicalKey: string,
  costs: { water: number; gas: number; electricity: number; fixed: number; total: number },
  propName: string,
  monthlyStats: Map<string, CategoryBreakdown & { total: number }>,
  propertyCostsByMonth: Map<string, PropertyCost[]>,
): void => {
  const existing = monthlyStats.get(logicalKey) || DEFAULT_STATS;
  monthlyStats.set(logicalKey, {
    water: existing.water + costs.water,
    gas: existing.gas + costs.gas,
    electricity: existing.electricity + costs.electricity,
    fixed: existing.fixed + costs.fixed,
    total: existing.total + costs.total,
  });
  const propCosts = propertyCostsByMonth.get(logicalKey) || [];
  propCosts.push({ name: propName, total: Number(costs.total.toFixed(2)) });
  propertyCostsByMonth.set(logicalKey, propCosts);
};

/** UA: Обробляє одну пару показань (поточне + попереднє), рахує витрати, накопичує в мапах. EN: Processes one reading pair, calculates costs, accumulates into maps. */
const processOneReading = (
  reading: DatabaseReading,
  prev: DatabaseReading,
  tariff: TariffRates | null,
  propName: string,
  monthlyStats: Map<string, CategoryBreakdown & { total: number }>,
  propertyCostsByMonth: Map<string, PropertyCost[]>,
  modelCosts?: CostBreakdown,
): string => {
  const logicalKey = getLogicalMonthKey(new Date(reading.date));
  const oldCosts = readingCosts(reading, prev, tariff);
  if (modelCosts && modelCosts.total !== oldCosts.total) {
    console.warn(
      `[services] dashboard reading ${reading.id}: services model ${modelCosts.total}, old model ${oldCosts.total}`,
    );
  }
  const costs = modelCosts ?? oldCosts;
  accumulateReadingCosts(logicalKey, costs, propName, monthlyStats, propertyCostsByMonth);
  return logicalKey;
};

/** UA: Чи вважати об'єкт "з незакритими показаннями" (до 28-го — попередній місяць, з 28-го — поточний). EN: Whether to count property as having pending readings (target month depends on day). */
const shouldCountPendingReadings = (
  latestReadingLogicalKey: string,
  currentDay: number,
  currentLogicalKey: string,
  prevMonthKey: string,
): boolean => {
  const isLateInMonth = currentDay >= 28;
  const targetKey = isLateInMonth ? currentLogicalKey : prevMonthKey;
  return !latestReadingLogicalKey || latestReadingLogicalKey < targetKey;
};

/** UA: Проходить по всіх показаннях одного об'єкта (пари по даті), оновлює мапи, повертає останні ключі. EN: Iterates readings of one property, updates maps, returns latest logical/month keys. */
const processPropertyReadings = (
  prop: DatabaseProperty,
  monthlyStats: Map<string, CategoryBreakdown & { total: number }>,
  propertyCostsByMonth: Map<string, PropertyCost[]>,
): { latestReadingLogicalKey: string; latestDataKey: string } => {
  const sorted = [...(prop.readings || [])].sort((a, b) => a.date.localeCompare(b.date));
  if (!prop.tariffs?.length) return { latestReadingLogicalKey: '', latestDataKey: '' };

  let latestReadingLogicalKey = '';
  let latestDataKey = '';

  for (let index = 1; index < sorted.length; index++) {
    const reading = sorted[index];
    const prev = sorted[index - 1];
    // UA: Тариф, що діяв на дату показника. EN: The tariff in force on the reading date.
    const logicalKey = processOneReading(
      reading,
      prev,
      tariffForDate(prop.tariffs, reading.date),
      prop.name,
      monthlyStats,
      propertyCostsByMonth,
      reading.id ? prop.costs?.get(reading.id) : undefined,
    );
    if (logicalKey > latestReadingLogicalKey) latestReadingLogicalKey = logicalKey;
    if (logicalKey > latestDataKey) latestDataKey = logicalKey;
  }
  return { latestReadingLogicalKey, latestDataKey };
};

/** UA: Результат агрегації по всіх об'єктах. EN: Result of aggregating all properties. */
interface AggregateResult {
  monthlyStats: Map<string, CategoryBreakdown & { total: number }>;
  propertyCostsByMonth: Map<string, PropertyCost[]>;
  latestDataKey: string;
  pendingReadingsCount: number;
}

/** UA: Агрегує витрати по всіх об'єктах користувача та рахує "незакриті" показання. EN: Aggregates costs across all user properties and counts pending readings. */
export const aggregateAllProperties = (
  typedProperties: DatabaseProperty[],
  currentDay: number,
  currentLogicalKey: string,
  prevMonthKey: string,
): AggregateResult => {
  const monthlyStats = new Map<string, CategoryBreakdown & { total: number }>();
  const propertyCostsByMonth = new Map<string, PropertyCost[]>();
  let latestDataKey = '';
  let pendingReadingsCount = 0;

  for (const prop of typedProperties) {
    const { latestReadingLogicalKey, latestDataKey: propLatestDataKey } = processPropertyReadings(
      prop,
      monthlyStats,
      propertyCostsByMonth,
    );
    if (propLatestDataKey > latestDataKey) latestDataKey = propLatestDataKey;
    if (
      shouldCountPendingReadings(
        latestReadingLogicalKey,
        currentDay,
        currentLogicalKey,
        prevMonthKey,
      )
    ) {
      pendingReadingsCount++;
    }
  }
  return { monthlyStats, propertyCostsByMonth, latestDataKey, pendingReadingsCount };
};

/** UA: Будує масив тренду за останні 6 місяців (місяць + сума). EN: Builds six-month trend array (month + total). */
const buildSixMonthTrend = (
  monthlyStats: Map<string, CategoryBreakdown & { total: number }>,
  latestDate: Date,
): MonthTrend[] => {
  const trend: MonthTrend[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = subMonths(latestDate, i);
    const key = format(d, 'yyyy-MM');
    trend.push({
      month: new Date(`${key}-01T00:00:00Z`),
      total: Number((monthlyStats.get(key)?.total || 0).toFixed(2)),
    });
  }
  return trend;
};

// --- Public API / Публічний API ---

/**
 * UA: Завантажує нерухомості з показаннями/тарифами, агрегує витрати по місяцях, повертає дані для дашборду.
 * EN: Loads properties with readings/tariffs, aggregates spending by month, returns dashboard payload.
 */
export const getDashboardAnalytics = async (userId: string): Promise<FullDashboardData> => {
  const today = new Date();
  const currentDay = getDate(today);
  const currentLogicalKey = getLogicalMonthKey(today);
  const prevMonthKey = format(subMonths(today, 1), 'yyyy-MM');

  const rangeStart = startOfMonth(subMonths(today, 12));

  const owned = await db
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.user_id, userId));
  const memberRows = await db
    .select({ property_id: propertyMembers.property_id })
    .from(propertyMembers)
    .where(eq(propertyMembers.user_id, userId));
  const ownedIds = owned.map(p => p.id);
  const memberIds = memberRows.map(r => r.property_id);
  const allIds = [...new Set([...ownedIds, ...memberIds])];
  if (allIds.length === 0) {
    return {
      currentMonthName: new Date().toISOString(),
      totalSpentCurrentMonth: 0,
      totalSpentLastMonth: 0,
      pendingReadingsCount: 0,
      activeProperties: 0,
      spendingBreakdown: { water: 0, gas: 0, electricity: 0, fixed: 0 },
      costByProperty: [],
      sixMonthTrend: [],
    };
  }

  const propertyRows = await db.select().from(properties).where(inArray(properties.id, allIds));
  const readingRows = await db
    .select()
    .from(readings)
    .where(and(inArray(readings.property_id, allIds), gte(readings.date, rangeStart)));
  const tariffRows = await db
    .select()
    .from(tariffs)
    .where(inArray(tariffs.property_id, allIds))
    .orderBy(asc(tariffs.start_date));

  const modelCosts = await getCostsByReading(allIds);

  const typedProperties: DatabaseProperty[] = propertyRows.map(prop => ({
    id: prop.id,
    name: prop.name,
    electricity_type: prop.electricity_type,
    readings: readingRows
      .filter(r => r.property_id === prop.id)
      .map(r => ({ ...r, date: r.date.toISOString(), water: r.water ?? 0, gas: r.gas ?? 0 })),
    tariffs: tariffRows.filter(t => t.property_id === prop.id),
    costs: modelCosts,
  }));

  // UA: Агрегація по всіх об'єктах. EN: Aggregate across all properties.
  const { monthlyStats, propertyCostsByMonth, latestDataKey, pendingReadingsCount } =
    aggregateAllProperties(typedProperties, currentDay, currentLogicalKey, prevMonthKey);

  // UA: Ключ "останнього" місяця з даними; якщо немає — поточний. EN: Latest month with data, or current.
  const effectiveLatestKey = latestDataKey || currentLogicalKey;
  const latestDate = new Date(`${effectiveLatestKey}-01T00:00:00Z`);
  const previousKey = format(subMonths(latestDate, 1), 'yyyy-MM');

  const latestStats = monthlyStats.get(effectiveLatestKey) || DEFAULT_STATS;
  const prevStatsTotal = monthlyStats.get(previousKey)?.total || 0;
  const sixMonthTrend = buildSixMonthTrend(monthlyStats, latestDate);

  return {
    currentMonthName: latestDate.toISOString(),
    totalSpentCurrentMonth: Number(latestStats.total.toFixed(2)),
    totalSpentLastMonth: Number(prevStatsTotal.toFixed(2)),
    pendingReadingsCount,
    activeProperties: typedProperties.length,
    spendingBreakdown: {
      water: Number(latestStats.water.toFixed(2)),
      gas: Number(latestStats.gas.toFixed(2)),
      electricity: Number(latestStats.electricity.toFixed(2)),
      fixed: Number(latestStats.fixed.toFixed(2)),
    },
    costByProperty: propertyCostsByMonth.get(effectiveLatestKey) || [],
    sixMonthTrend,
  };
};

export default { getDashboardAnalytics };
