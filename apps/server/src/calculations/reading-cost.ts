/**
 * The one place that turns meter readings and a tariff into money.
 * Used by the property page, the readings list and the dashboard, so they always agree.
 * Pure functions: no database access, covered by reading-cost.test.ts.
 */

export type MeterKey =
  | 'water'
  | 'gas'
  | 'electricity_single'
  | 'electricity_day'
  | 'electricity_night';

/** Meter values of one reading, as stored in the `readings` table. */
export interface MeterValues {
  water: number | null;
  gas: number | null;
  electricity_single: number | null;
  electricity_day: number | null;
  electricity_night: number | null;
}

/**
 * Meter replacement recorded on a reading: the old meter's final value and the
 * new meter's starting value. Both are optional.
 */
export interface MeterReplacement {
  water_baseline?: number | null;
  water_old_final?: number | null;
  gas_baseline?: number | null;
  gas_old_final?: number | null;
  electricity_baseline_single?: number | null;
  electricity_baseline_day?: number | null;
  electricity_baseline_night?: number | null;
  electricity_old_final_single?: number | null;
  electricity_old_final_day?: number | null;
  electricity_old_final_night?: number | null;
}

export type ReadingValues = MeterValues & MeterReplacement;

/** Prices of one tariff, as stored in the `tariffs` table. */
export interface TariffRates {
  rate_electricity_single: number | null;
  rate_electricity_day: number | null;
  rate_electricity_night: number | null;
  rate_water: number | null;
  rate_gas: number | null;
  fixed_internet: number | null;
  fixed_maintenance: number | null;
  fixed_gas_delivery: number | null;
}

export type MeterDiff = Record<MeterKey, number>;

export interface CostBreakdown {
  water: number;
  gas: number;
  electricity: number;
  fixed: number;
  total: number;
}

const ZERO_DIFF: MeterDiff = {
  water: 0,
  gas: 0,
  electricity_single: 0,
  electricity_day: 0,
  electricity_night: 0,
};

export const ZERO_COSTS: CostBreakdown = { water: 0, gas: 0, electricity: 0, fixed: 0, total: 0 };

const REPLACEMENT_KEYS: Record<
  MeterKey,
  { baseline: keyof MeterReplacement; oldFinal: keyof MeterReplacement }
> = {
  water: { baseline: 'water_baseline', oldFinal: 'water_old_final' },
  gas: { baseline: 'gas_baseline', oldFinal: 'gas_old_final' },
  electricity_single: {
    baseline: 'electricity_baseline_single',
    oldFinal: 'electricity_old_final_single',
  },
  electricity_day: { baseline: 'electricity_baseline_day', oldFinal: 'electricity_old_final_day' },
  electricity_night: {
    baseline: 'electricity_baseline_night',
    oldFinal: 'electricity_old_final_night',
  },
};

/** Rounds to whole kopecks. */
export const roundMoney = (value: number): number => Math.round(value * 100) / 100;

/**
 * Consumption of one meter between two readings. Never negative.
 * - Replacement with the old meter's final value: (oldFinal − prev) + (current − baseline).
 * - Replacement with only a baseline: current − baseline.
 * - No previous value and no replacement: 0 (nothing to compare with).
 */
export function meterConsumption(
  current: number | null,
  prev: number | null,
  baseline?: number | null,
  oldFinal?: number | null,
): number {
  if (current == null) return 0;
  if (oldFinal != null) {
    return Math.max(0, oldFinal - (prev ?? 0)) + Math.max(0, current - (baseline ?? 0));
  }
  if (baseline != null) return Math.max(0, current - baseline);
  if (prev == null) return 0;
  return Math.max(0, current - prev);
}

/** Consumption of every meter between the previous reading and this one. */
export function readingConsumption(current: ReadingValues, prev: MeterValues | null): MeterDiff {
  if (!prev) return { ...ZERO_DIFF };
  const diff = { ...ZERO_DIFF };
  for (const key of Object.keys(ZERO_DIFF) as MeterKey[]) {
    const r = REPLACEMENT_KEYS[key];
    diff[key] = meterConsumption(current[key], prev[key], current[r.baseline], current[r.oldFinal]);
  }
  return diff;
}

/** Whether the reading was taken from a two-zone (day/night) electricity meter. */
export const isDoubleZoneReading = (values: MeterValues): boolean =>
  values.electricity_day != null || values.electricity_night != null;

/**
 * Money for one reading period.
 * The first reading of a property has nothing before it, so it costs nothing:
 * pass `prev = null` and every part, fixed costs included, is 0.
 * Each part and the total are rounded to kopecks separately, so the parts may
 * differ from the total by a kopeck.
 */
export function readingCosts(
  current: ReadingValues,
  prev: MeterValues | null,
  tariff: TariffRates | null,
): CostBreakdown {
  if (!prev || !tariff) return { ...ZERO_COSTS };
  const price = (value: number | null) => Number(value) || 0;
  const diff = readingConsumption(current, prev);

  const electricity = isDoubleZoneReading(current)
    ? diff.electricity_day * price(tariff.rate_electricity_day) +
      diff.electricity_night * price(tariff.rate_electricity_night)
    : diff.electricity_single * price(tariff.rate_electricity_single);

  const water = diff.water * price(tariff.rate_water);
  const gas = diff.gas * price(tariff.rate_gas);
  const fixed =
    price(tariff.fixed_internet) +
    price(tariff.fixed_maintenance) +
    price(tariff.fixed_gas_delivery);
  return {
    water: roundMoney(water),
    gas: roundMoney(gas),
    electricity: roundMoney(electricity),
    fixed: roundMoney(fixed),
    total: roundMoney(water + gas + electricity + fixed),
  };
}

/**
 * The tariff in force on a date: the one with the latest start date on or before it.
 * `tariffs` may be in any order. Dates are compared as YYYY-MM-DD.
 */
export function tariffForDate<T extends { start_date: string }>(
  tariffs: readonly T[],
  date: string | Date,
): T | null {
  const day = (date instanceof Date ? date.toISOString() : date).slice(0, 10);
  let found: T | null = null;
  for (const t of tariffs) {
    if (t.start_date <= day && (!found || t.start_date > found.start_date)) found = t;
  }
  return found;
}
