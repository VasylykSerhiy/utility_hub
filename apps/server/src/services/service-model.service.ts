import { asc, eq, inArray } from 'drizzle-orm';

import type { ServiceDef, ServiceReading } from '../calculations/service-cost';
import type { Database } from '../db';
import {
  meters,
  readings,
  readingValues,
  serviceDiscounts,
  servicePriceRates,
  servicePrices,
  services,
} from '../db/schema';

type Executor = Pick<Database, 'select'>;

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

  return { services: defs, readings: serviceReadings };
}
