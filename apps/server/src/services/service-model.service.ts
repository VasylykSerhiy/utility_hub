import { randomUUID } from 'node:crypto';
import { asc, eq, inArray } from 'drizzle-orm';

import {
  type ConvertedProperty,
  convertProperty,
  type LegacyReading,
  type LegacyTariff,
} from '../calculations/legacy-to-services';
import type { CostBreakdown } from '../calculations/reading-cost';
import {
  legacyBreakdown,
  type PropertyUnits,
  propertyServiceCosts,
  type ServiceDef,
  type ServiceReading,
} from '../calculations/service-cost';
import { type Database, db } from '../db';
import {
  meters,
  properties,
  readings,
  readingValues,
  serviceDiscounts,
  servicePriceRates,
  servicePrices,
  services,
  tariffs,
} from '../db/schema';

/** The database or a transaction. */
export type Executor = Database | Parameters<Parameters<Database['transaction']>[0]>[0];

/** Everything `propertyServiceCosts` needs for one property, read from the new tables. */
export async function loadPropertyServiceModel(executor: Executor, propertyId: string) {
  const serviceRows = await executor
    .select()
    .from(services)
    .where(eq(services.property_id, propertyId))
    .orderBy(asc(services.sort_order));
  const serviceIds = serviceRows.map(s => s.id);

  const priceRows = serviceIds.length
    ? await executor
        .select()
        .from(servicePrices)
        .where(inArray(servicePrices.service_id, serviceIds))
    : [];
  const priceIds = priceRows.map(p => p.id);
  const rateRows = priceIds.length
    ? await executor
        .select()
        .from(servicePriceRates)
        .where(inArray(servicePriceRates.price_id, priceIds))
    : [];
  const discountRows = serviceIds.length
    ? await executor
        .select()
        .from(serviceDiscounts)
        .where(inArray(serviceDiscounts.service_id, serviceIds))
    : [];

  const defs: ServiceDef[] = serviceRows.map(s => ({
    id: s.id,
    kind: s.kind,
    billing: s.billing,
    meter_id: s.meter_id,
    unit_basis: s.unit_basis,
    active_months: s.active_months,
    prices: priceRows
      .filter(p => p.service_id === s.id)
      .map(p => ({
        valid_from: p.valid_from,
        fixed_amount: p.fixed_amount,
        rates: rateRows
          .filter(r => r.price_id === p.id)
          .map(r => ({ zone: r.zone, up_to: r.up_to, rate: r.rate })),
      })),
    discounts: discountRows
      .filter(d => d.service_id === s.id)
      .map(d => ({ kind: d.kind, value: d.value, valid_from: d.valid_from, valid_to: d.valid_to })),
  }));

  const readingRows = await executor
    .select({ id: readings.id, date: readings.date })
    .from(readings)
    .where(eq(readings.property_id, propertyId))
    .orderBy(asc(readings.date));
  const meterIds = (
    await executor.select({ id: meters.id }).from(meters).where(eq(meters.property_id, propertyId))
  ).map(m => m.id);
  const valueRows = meterIds.length
    ? await executor.select().from(readingValues).where(inArray(readingValues.meter_id, meterIds))
    : [];

  const byReading = new Map<string, ServiceReading['values'][number][]>();
  for (const v of valueRows) {
    const list = byReading.get(v.reading_id) ?? [];
    list.push(v);
    byReading.set(v.reading_id, list);
  }
  const serviceReadings: ServiceReading[] = readingRows.map(r => ({
    id: r.id,
    date: r.date,
    values: byReading.get(r.id) ?? [],
  }));

  const [unitsRow] = await executor
    .select({ residents: properties.residents, area_m2: properties.area_m2 })
    .from(properties)
    .where(eq(properties.id, propertyId));
  const units: PropertyUnits = {
    residents: unitsRow?.residents ?? null,
    area_m2: unitsRow?.area_m2 ?? null,
  };

  return { services: defs, readings: serviceReadings, units };
}

/** Writes a converted property into the new tables. Returns how many prices and values it wrote. */
export async function insertConvertedProperty(
  executor: Executor,
  propertyId: string,
  converted: ConvertedProperty,
) {
  let prices = 0;
  if (converted.meters.length) {
    await executor
      .insert(meters)
      .values(converted.meters.map(m => ({ ...m, property_id: propertyId })));
  }
  for (const s of converted.services) {
    await executor.insert(services).values({
      id: s.id,
      property_id: propertyId,
      kind: s.kind,
      name: s.name,
      billing: s.billing,
      meter_id: s.meter_id,
      sort_order: s.sort_order,
    });
    for (const p of s.prices) {
      const priceId = randomUUID();
      await executor.insert(servicePrices).values({
        id: priceId,
        service_id: s.id,
        valid_from: p.valid_from,
        fixed_amount: p.fixed_amount,
      });
      if (p.rates.length) {
        await executor
          .insert(servicePriceRates)
          .values(p.rates.map(r => ({ ...r, price_id: priceId })));
      }
      prices++;
    }
  }
  const valueRows = [...converted.values.entries()].flatMap(([readingId, list]) =>
    list.map(v => ({ ...v, reading_id: readingId })),
  );
  for (let i = 0; i < valueRows.length; i += 500) {
    await executor.insert(readingValues).values(valueRows.slice(i, i + 500));
  }
  return { prices, values: valueRows.length };
}

/** Old-model rows of one property, in the order the old calculation uses. */
export async function loadLegacyProperty(executor: Executor, propertyId: string) {
  const readingRows = (await executor
    .select()
    .from(readings)
    .where(eq(readings.property_id, propertyId))
    .orderBy(asc(readings.date))) as LegacyReading[];
  const tariffRows = (await executor
    .select()
    .from(tariffs)
    .where(eq(tariffs.property_id, propertyId))
    .orderBy(asc(tariffs.start_date))) as LegacyTariff[];
  return { readings: readingRows, tariffs: tariffRows };
}

/**
 * Until the app edits services itself, the new tables are rebuilt from the old ones after
 * every change of readings, tariffs or the electricity type, so both always agree.
 * Call it in the same transaction as the change.
 */
export async function syncPropertyServiceModel(executor: Executor, propertyId: string) {
  const [property] = await executor
    .select({ id: properties.id, electricity_type: properties.electricity_type })
    .from(properties)
    .where(eq(properties.id, propertyId));
  if (!property) return;

  await executor.delete(services).where(eq(services.property_id, propertyId));
  await executor.delete(meters).where(eq(meters.property_id, propertyId));
  const legacy = await loadLegacyProperty(executor, propertyId);
  const converted = convertProperty(property, legacy.readings, legacy.tariffs, randomUUID);
  await insertConvertedProperty(executor, propertyId, converted);
}

/**
 * Money per reading from the new tables, in the old API shape.
 * Properties not moved yet are left out: callers fall back to the old calculation.
 */
export async function getCostsByReading(propertyIds: readonly string[], executor: Executor = db) {
  const costs = new Map<string, CostBreakdown>();
  for (const propertyId of new Set(propertyIds)) {
    const model = await loadPropertyServiceModel(executor, propertyId);
    if (!model.services.length) continue;
    for (const c of propertyServiceCosts(model.readings, model.services, model.units)) {
      costs.set(c.reading_id, legacyBreakdown(c, model.services));
    }
  }
  return costs;
}
