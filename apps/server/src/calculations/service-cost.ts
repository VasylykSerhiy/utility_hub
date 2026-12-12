/**
 * Money per service: meters → services → prices from a date.
 * Pure functions: no database access, covered by service-cost.test.ts.
 * Replaces reading-cost.ts once the server reads the new tables (stage 1 of "own services").
 */

import { type CostBreakdown, meterConsumption, roundMoney } from './reading-cost';

export type MeterZone = 'total' | 'day' | 'night';
export type ServiceBilling = 'meter' | 'fixed' | 'per_unit';
export type ServiceKind =
  | 'electricity'
  | 'gas'
  | 'gas_distribution'
  | 'water_supply'
  | 'water_drainage'
  | 'hot_water'
  | 'heating'
  | 'garbage'
  | 'maintenance'
  | 'internet'
  | 'intercom'
  | 'custom';

/** One meter's value in one reading (a `reading_values` row). */
export interface MeterReadingValue {
  meter_id: string;
  zone: MeterZone;
  value: number;
  old_meter_final?: number | null;
  new_meter_start?: number | null;
}

export interface ServiceReading {
  id: string;
  date: string | Date;
  values: readonly MeterReadingValue[];
}

export interface PriceRate {
  zone: MeterZone;
  /** Upper bound of a tier; null = everything above the previous tier. */
  up_to: number | null;
  rate: number;
}

export interface ServicePriceDef {
  valid_from: string;
  fixed_amount: number | null;
  rates: readonly PriceRate[];
}

export interface ServiceDiscountDef {
  kind: 'percent' | 'amount';
  value: number;
  valid_from: string;
  valid_to: string | null;
}

export interface ServiceDef {
  id: string;
  kind: ServiceKind;
  billing: ServiceBilling;
  meter_id: string | null;
  unit_basis: 'residents' | 'area_m2' | null;
  /** Months (1–12) the service is charged in; null = all year. */
  active_months: readonly number[] | null;
  prices: readonly ServicePriceDef[];
  discounts: readonly ServiceDiscountDef[];
}

export interface PropertyUnits {
  residents: number | null;
  area_m2: number | null;
}

export interface ServiceCost {
  service_id: string;
  /** Rounded to kopecks. */
  amount: number;
  /** Not rounded: sum these, then round, to get totals that match. */
  raw: number;
}

export interface ReadingServiceCosts {
  reading_id: string;
  services: ServiceCost[];
  total: number;
}

/** YYYY-MM-DD in UTC, the same way reading-cost.ts compares dates. */
export const dayOf = (date: string | Date): string =>
  (date instanceof Date ? date.toISOString() : date).slice(0, 10);

/** The price in force on a day: the latest `valid_from` on or before it. */
export function priceForDay(
  prices: readonly ServicePriceDef[],
  day: string,
): ServicePriceDef | null {
  let found: ServicePriceDef | null = null;
  for (const p of prices) {
    if (p.valid_from <= day && (!found || p.valid_from > found.valid_from)) found = p;
  }
  return found;
}

/**
 * Money for a quantity at tiered rates of one zone.
 * Tiers are ordered by `up_to`; one rate with `up_to = null` is a plain price.
 */
export function tieredAmount(quantity: number, rates: readonly PriceRate[]): number {
  const tiers = [...rates].sort((a, b) => (a.up_to ?? Infinity) - (b.up_to ?? Infinity));
  let amount = 0;
  let floor = 0;
  for (const tier of tiers) {
    const ceiling = tier.up_to ?? Infinity;
    const portion = Math.min(quantity, ceiling) - floor;
    if (portion > 0) amount += portion * tier.rate;
    floor = ceiling;
    if (quantity <= floor) break;
  }
  return amount;
}

/** Applies the discounts in force on a day: percents first, then amounts. Never below 0. */
export function applyDiscounts(
  amount: number,
  discounts: readonly ServiceDiscountDef[],
  day: string,
): number {
  let percent = 0;
  let fixed = 0;
  for (const d of discounts) {
    if (d.valid_from > day || (d.valid_to != null && d.valid_to < day)) continue;
    if (d.kind === 'percent') percent += d.value;
    else fixed += d.value;
  }
  if (percent === 0 && fixed === 0) return amount;
  return Math.max(0, amount * (1 - Math.min(percent, 100) / 100) - fixed);
}

const valueKey = (meterId: string, zone: MeterZone) => `${meterId}:${zone}`;

/**
 * Costs of every reading of one property, oldest first.
 * - The first reading costs nothing: there is nothing before it.
 * - Consumption counts from the meter's last known value, even if a reading in between skipped it.
 * - A meter service is charged for every zone the current reading has a value for.
 */
export function propertyServiceCosts(
  readings: readonly ServiceReading[],
  services: readonly ServiceDef[],
  units: PropertyUnits = { residents: null, area_m2: null },
): ReadingServiceCosts[] {
  const sorted = [...readings].sort((a, b) => dayOrder(a.date, b.date));
  const lastKnown = new Map<string, number>();
  const result: ReadingServiceCosts[] = [];

  sorted.forEach((reading, index) => {
    const day = dayOf(reading.date);
    const month = Number(day.slice(5, 7));
    const consumption = new Map<string, number>();
    for (const v of reading.values) {
      const prev = lastKnown.get(valueKey(v.meter_id, v.zone)) ?? null;
      consumption.set(
        valueKey(v.meter_id, v.zone),
        meterConsumption(v.value, prev, v.new_meter_start, v.old_meter_final),
      );
    }

    const costs: ServiceCost[] = services.map(service => {
      const raw = index === 0 ? 0 : serviceAmount(service, reading, consumption, units, day, month);
      return { service_id: service.id, amount: roundMoney(raw), raw };
    });
    result.push({
      reading_id: reading.id,
      services: costs,
      total: roundMoney(costs.reduce((sum, c) => sum + c.raw, 0)),
    });

    for (const v of reading.values) lastKnown.set(valueKey(v.meter_id, v.zone), v.value);
  });
  return result;
}

function serviceAmount(
  service: ServiceDef,
  reading: ServiceReading,
  consumption: Map<string, number>,
  units: PropertyUnits,
  day: string,
  month: number,
): number {
  if (service.active_months && !service.active_months.includes(month)) return 0;
  const price = priceForDay(service.prices, day);
  if (!price) return 0;

  let amount = 0;
  if (service.billing === 'fixed') {
    amount = Number(price.fixed_amount) || 0;
  } else if (service.billing === 'per_unit') {
    const quantity = Number(service.unit_basis ? units[service.unit_basis] : 0) || 0;
    amount = tieredAmount(
      quantity,
      price.rates.filter(r => r.zone === 'total'),
    );
  } else {
    for (const v of reading.values) {
      if (v.meter_id !== service.meter_id) continue;
      const used = consumption.get(valueKey(v.meter_id, v.zone)) ?? 0;
      amount += tieredAmount(
        used,
        price.rates.filter(r => r.zone === v.zone),
      );
    }
  }
  return applyDiscounts(amount, service.discounts, day);
}

const dayOrder = (a: string | Date, b: string | Date) => {
  const x = a instanceof Date ? a.getTime() : Date.parse(a);
  const y = b instanceof Date ? b.getTime() : Date.parse(b);
  return x - y;
};

/** Which part of the old API breakdown a service belongs to. */
export function legacyGroup(kind: ServiceKind): 'water' | 'gas' | 'electricity' | 'fixed' {
  if (kind === 'electricity') return 'electricity';
  if (kind === 'gas') return 'gas';
  if (kind === 'water_supply' || kind === 'water_drainage' || kind === 'hot_water') return 'water';
  return 'fixed';
}

/**
 * The old `{ water, gas, electricity, fixed, total }` shape, so the API does not change.
 * Parts are rounded separately and the total is rounded from the unrounded parts,
 * exactly as `readingCosts` does.
 */
export function legacyBreakdown(
  costs: ReadingServiceCosts,
  services: readonly Pick<ServiceDef, 'id' | 'kind' | 'billing'>[],
): CostBreakdown {
  const raw = { water: 0, gas: 0, electricity: 0, fixed: 0 };
  for (const cost of costs.services) {
    const service = services.find(s => s.id === cost.service_id);
    if (!service) continue;
    const group = service.billing === 'meter' ? legacyGroup(service.kind) : 'fixed';
    raw[group] += cost.raw;
  }
  return {
    water: roundMoney(raw.water),
    gas: roundMoney(raw.gas),
    electricity: roundMoney(raw.electricity),
    fixed: roundMoney(raw.fixed),
    total: roundMoney(raw.water + raw.gas + raw.electricity + raw.fixed),
  };
}
