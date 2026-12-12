/**
 * Converts one property from the old model (fixed meter columns on `readings`, one `tariffs`
 * row per period) to meters → services → prices, and checks to the kopeck that both models
 * give the same money for every reading. Pure functions; the database part is in
 * db/migrate-services.ts.
 */

import {
  type CostBreakdown,
  isDoubleZoneReading,
  type ReadingValues,
  readingCosts,
  type TariffRates,
  tariffForDate,
  ZERO_COSTS,
} from './reading-cost';
import {
  dayOf,
  legacyBreakdown,
  type MeterReadingValue,
  type MeterZone,
  type PriceRate,
  propertyServiceCosts,
  type ReadingServiceCosts,
  type ServiceDef,
  type ServiceKind,
  type ServicePriceDef,
} from './service-cost';

export interface LegacyReading extends ReadingValues {
  id: string;
  date: string | Date;
}

export interface LegacyTariff extends TariffRates {
  start_date: string;
}

export interface LegacyProperty {
  id: string;
  electricity_type: 'single' | 'double' | null;
}

export interface NewMeter {
  id: string;
  kind: 'electricity' | 'water' | 'gas';
  name: string;
  unit: 'kwh' | 'm3';
  zones: 1 | 2;
  sort_order: number;
}

export interface NewService extends ServiceDef {
  name: string | null;
  sort_order: number;
}

export interface ConvertedProperty {
  meters: NewMeter[];
  services: NewService[];
  /** reading id → values of that reading. */
  values: Map<string, MeterReadingValue[]>;
}

export interface Mismatch {
  reading_id: string;
  date: string;
  old: CostBreakdown;
  new: CostBreakdown;
}

const used = (v: number | null | undefined) => v != null && Number(v) !== 0;

/** Readings oldest first; equal dates keep their order. */
export const sortReadings = <T extends { date: string | Date }>(readings: readonly T[]): T[] =>
  [...readings].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

export function convertProperty(
  property: LegacyProperty,
  readings: readonly LegacyReading[],
  tariffs: readonly LegacyTariff[],
  newId: () => string,
): ConvertedProperty {
  const anyReading = (pick: (r: LegacyReading) => (number | null | undefined)[]) =>
    readings.some(r => pick(r).some(used));
  const anyTariff = (pick: (t: LegacyTariff) => (number | null)[]) =>
    tariffs.some(t => pick(t).some(used));

  const hasElectricity =
    anyReading(r => [
      r.electricity_single,
      r.electricity_day,
      r.electricity_night,
      r.electricity_baseline_single,
      r.electricity_baseline_day,
      r.electricity_baseline_night,
      r.electricity_old_final_single,
      r.electricity_old_final_day,
      r.electricity_old_final_night,
    ]) ||
    anyTariff(t => [t.rate_electricity_single, t.rate_electricity_day, t.rate_electricity_night]);
  const hasWater =
    anyReading(r => [r.water, r.water_baseline, r.water_old_final]) ||
    anyTariff(t => [t.rate_water]);
  const hasGas =
    anyReading(r => [r.gas, r.gas_baseline, r.gas_old_final]) || anyTariff(t => [t.rate_gas]);
  const doubleZone =
    property.electricity_type === 'double' || readings.some(r => isDoubleZoneReading(r));

  const meters: NewMeter[] = [];
  const addMeter = (m: Omit<NewMeter, 'id' | 'sort_order'>) => {
    const meter = { ...m, id: newId(), sort_order: meters.length };
    meters.push(meter);
    return meter;
  };
  const electricity = hasElectricity
    ? addMeter({ kind: 'electricity', name: 'Електрика', unit: 'kwh', zones: doubleZone ? 2 : 1 })
    : null;
  const water = hasWater ? addMeter({ kind: 'water', name: 'Вода', unit: 'm3', zones: 1 }) : null;
  const gas = hasGas ? addMeter({ kind: 'gas', name: 'Газ', unit: 'm3', zones: 1 }) : null;

  // Prices of each service, one per tariff row, merged when nothing changed.
  const byStart = new Map<string, LegacyTariff>();
  for (const t of tariffs) {
    const day = dayOf(t.start_date);
    if (!byStart.has(day)) byStart.set(day, t); // tariffForDate also keeps the first of equal dates
  }
  const ordered = [...byStart.entries()].sort(([a], [b]) => a.localeCompare(b));
  const pricesFrom = (build: (t: LegacyTariff) => Omit<ServicePriceDef, 'valid_from'>) => {
    const prices: ServicePriceDef[] = [];
    for (const [day, t] of ordered) {
      const price = { valid_from: day, ...build(t) };
      const last = prices[prices.length - 1];
      if (last && samePrice(last, price)) continue;
      prices.push(price);
    }
    return prices;
  };
  const rates = (...pairs: [MeterZone, number | null][]): PriceRate[] =>
    pairs
      .filter(([, rate]) => rate != null)
      .map(([zone, rate]) => ({ zone, up_to: null, rate: Number(rate) }));

  const services: NewService[] = [];
  const addService = (
    kind: ServiceKind,
    name: string | null,
    rest: Pick<ServiceDef, 'billing' | 'meter_id' | 'prices'>,
  ) => {
    services.push({
      id: newId(),
      kind,
      name,
      unit_basis: null,
      active_months: null,
      discounts: [],
      sort_order: services.length,
      ...rest,
    });
  };

  if (electricity) {
    addService('electricity', null, {
      billing: 'meter',
      meter_id: electricity.id,
      prices: pricesFrom(t => ({
        fixed_amount: null,
        rates: rates(
          ['total', t.rate_electricity_single],
          ['day', t.rate_electricity_day],
          ['night', t.rate_electricity_night],
        ),
      })),
    });
  }
  if (water) {
    addService('water_supply', 'Вода', {
      billing: 'meter',
      meter_id: water.id,
      prices: pricesFrom(t => ({ fixed_amount: null, rates: rates(['total', t.rate_water]) })),
    });
  }
  if (gas) {
    addService('gas', null, {
      billing: 'meter',
      meter_id: gas.id,
      prices: pricesFrom(t => ({ fixed_amount: null, rates: rates(['total', t.rate_gas]) })),
    });
  }
  // Same order as the old sum: internet + maintenance + gas delivery.
  const fixed: [ServiceKind, keyof TariffRates][] = [
    ['internet', 'fixed_internet'],
    ['maintenance', 'fixed_maintenance'],
    ['gas_distribution', 'fixed_gas_delivery'],
  ];
  for (const [kind, column] of fixed) {
    if (!anyTariff(t => [t[column]])) continue;
    addService(kind, null, {
      billing: 'fixed',
      meter_id: null,
      prices: pricesFrom(t => ({
        fixed_amount: t[column] == null ? null : Number(t[column]),
        rates: [],
      })),
    });
  }

  const values = new Map<string, MeterReadingValue[]>();
  for (const r of readings) {
    values.set(r.id, readingMeterValues(r, electricity?.id, water?.id, gas?.id));
  }

  return { meters, services, values };
}

/** One old reading as `reading_values` rows of the meters that exist. */
function readingMeterValues(
  r: LegacyReading,
  electricityId: string | undefined,
  waterId: string | undefined,
  gasId: string | undefined,
): MeterReadingValue[] {
  const list: MeterReadingValue[] = [];
  const push = (
    meterId: string | undefined,
    zone: MeterZone,
    value: number | null,
    start?: number | null,
    final?: number | null,
  ) => {
    if (!meterId || value == null) return;
    list.push({
      meter_id: meterId,
      zone,
      value: Number(value),
      new_meter_start: start == null ? null : Number(start),
      old_meter_final: final == null ? null : Number(final),
    });
  };
  if (isDoubleZoneReading(r)) {
    push(
      electricityId,
      'day',
      r.electricity_day,
      r.electricity_baseline_day,
      r.electricity_old_final_day,
    );
    push(
      electricityId,
      'night',
      r.electricity_night,
      r.electricity_baseline_night,
      r.electricity_old_final_night,
    );
  } else {
    push(
      electricityId,
      'total',
      r.electricity_single,
      r.electricity_baseline_single,
      r.electricity_old_final_single,
    );
  }
  push(waterId, 'total', r.water, r.water_baseline, r.water_old_final);
  push(gasId, 'total', r.gas, r.gas_baseline, r.gas_old_final);
  return list;
}

function samePrice(a: Omit<ServicePriceDef, 'valid_from'>, b: Omit<ServicePriceDef, 'valid_from'>) {
  if ((a.fixed_amount ?? null) !== (b.fixed_amount ?? null)) return false;
  if (a.rates.length !== b.rates.length) return false;
  return a.rates.every((r, i) => {
    const o = b.rates[i];
    return o && r.zone === o.zone && r.up_to === o.up_to && r.rate === o.rate;
  });
}

/** Old and new money for every reading of a property; returns where they differ. */
export function reconcileProperty(
  readings: readonly LegacyReading[],
  tariffs: readonly LegacyTariff[],
  converted: ConvertedProperty,
): Mismatch[] {
  const fresh = propertyServiceCosts(
    readings.map(r => ({ id: r.id, date: r.date, values: converted.values.get(r.id) ?? [] })),
    converted.services,
  );
  return compareWithLegacy(readings, tariffs, fresh, converted.services);
}

/** Compares costs from the new model with what the old model gives for the same readings. */
export function compareWithLegacy(
  readings: readonly LegacyReading[],
  tariffs: readonly LegacyTariff[],
  fresh: readonly ReadingServiceCosts[],
  services: readonly Pick<ServiceDef, 'id' | 'kind' | 'billing'>[],
): Mismatch[] {
  const sorted = sortReadings(readings);
  const keys = ['water', 'gas', 'electricity', 'fixed', 'total'] as const;
  const mismatches: Mismatch[] = [];
  sorted.forEach((reading, index) => {
    const prev = index > 0 ? (sorted[index - 1] ?? null) : null;
    const old = readingCosts(reading, prev, tariffForDate(tariffs, reading.date));
    const costs = fresh.find(c => c.reading_id === reading.id);
    const now = costs ? legacyBreakdown(costs, services) : { ...ZERO_COSTS };
    if (keys.some(k => old[k] !== now[k])) {
      mismatches.push({ reading_id: reading.id, date: dayOf(reading.date), old, new: now });
    }
  });
  return mismatches;
}
