/**
 * Meters, services and prices of a property (stage 2 of "own services").
 * Reading: any member. Changes: owner or admin. Every change goes to the audit log.
 *
 * Until the switch to the new tables as the source of truth, syncPropertyServiceModel
 * rebuilds them from the old columns after each reading or tariff change, which would
 * undo edits made here. The web app does not call the write endpoints before that switch.
 */
import type { IMeterItem, IPropertyServices, IServiceItem, IServicePrice } from '@workspace/types';
import type {
  MeterCreateSchema,
  MeterUpdateSchema,
  PricesFromDateSchema,
  PriceUpdateSchema,
  PropertyUnitsSchema,
  ServiceCreateSchema,
  ServiceUpdateSchema,
} from '@workspace/utils/schemas/services';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import { db } from '../db';
import { meters, properties, servicePriceRates, servicePrices, services } from '../db/schema';
import { assertFound, badRequest, conflict } from '../utils/http-errors';
import { AUDIT_ACTIONS, type AuditAction, insertAuditLog } from './audit.service';
import { ensureCanAccessProperty, ensureOwner } from './property-access.service';
import type { Executor } from './service-model.service';

interface Actor {
  userId: string;
  propertyId: string;
  actorEmail?: string;
}

const audit = (
  actor: Actor,
  action: AuditAction,
  entityType: string,
  entityId: string,
  details?: Record<string, unknown>,
) =>
  insertAuditLog({
    userId: actor.userId,
    propertyId: actor.propertyId,
    action,
    entityType,
    entityId,
    details,
    actorEmail: actor.actorEmail,
  });

const today = () => new Date().toISOString().slice(0, 10);

// --- Reading ---

export async function getPropertyServices(
  userId: string,
  propertyId: string,
): Promise<IPropertyServices> {
  await ensureCanAccessProperty(userId, propertyId);

  const [property] = await db
    .select({ residents: properties.residents, area_m2: properties.area_m2 })
    .from(properties)
    .where(eq(properties.id, propertyId));
  assertFound(property, 'Property not found');

  const meterRows = await db
    .select()
    .from(meters)
    .where(eq(meters.property_id, propertyId))
    .orderBy(asc(meters.sort_order), asc(meters.created_at));
  const serviceRows = await db
    .select()
    .from(services)
    .where(eq(services.property_id, propertyId))
    .orderBy(asc(services.sort_order), asc(services.created_at));
  const prices = await loadPrices(
    db,
    serviceRows.map(s => s.id),
  );

  const day = today();
  return {
    residents: property.residents,
    areaM2: property.area_m2,
    meters: meterRows.map(
      (m): IMeterItem => ({
        id: m.id,
        kind: m.kind,
        name: m.name,
        unit: m.unit,
        zones: m.zones === 2 ? 2 : 1,
        sortOrder: m.sort_order,
        archivedAt: m.archived_at?.toISOString() ?? null,
      }),
    ),
    services: serviceRows.map((s): IServiceItem => {
      const own = prices.get(s.id) ?? [];
      return {
        id: s.id,
        kind: s.kind,
        name: s.name,
        billing: s.billing,
        meterId: s.meter_id,
        unitBasis: s.unit_basis,
        sortOrder: s.sort_order,
        archivedAt: s.archived_at?.toISOString() ?? null,
        prices: own,
        currentPrice: priceOn(own, day),
      };
    }),
  };
}

async function loadPrices(executor: Executor, serviceIds: string[]) {
  const byService = new Map<string, IServicePrice[]>();
  if (!serviceIds.length) return byService;
  const priceRows = await executor
    .select()
    .from(servicePrices)
    .where(inArray(servicePrices.service_id, serviceIds))
    .orderBy(asc(servicePrices.valid_from));
  const rateRows = priceRows.length
    ? await executor
        .select()
        .from(servicePriceRates)
        .where(
          inArray(
            servicePriceRates.price_id,
            priceRows.map(p => p.id),
          ),
        )
    : [];
  for (const p of priceRows) {
    const list = byService.get(p.service_id) ?? [];
    list.push({
      id: p.id,
      validFrom: p.valid_from,
      fixedAmount: p.fixed_amount,
      rates: rateRows
        .filter(r => r.price_id === p.id)
        .map(r => ({ zone: r.zone, upTo: r.up_to, rate: r.rate })),
    });
    byService.set(p.service_id, list);
  }
  return byService;
}

/** The price in force on a day; `prices` are oldest first. */
const priceOn = (prices: readonly IServicePrice[], day: string) =>
  prices.filter(p => p.validFrom <= day).at(-1) ?? null;

// --- Guards ---

/** A meter of this property, not archived. */
async function assertOwnMeter(executor: Executor, propertyId: string, meterId: string) {
  const [meter] = await executor
    .select({ id: meters.id })
    .from(meters)
    .where(
      and(eq(meters.id, meterId), eq(meters.property_id, propertyId), isNull(meters.archived_at)),
    );
  if (!meter) badRequest('Meter not found in this property');
}

async function assertOwnService(executor: Executor, propertyId: string, serviceId: string) {
  const [service] = await executor
    .select({ id: services.id })
    .from(services)
    .where(and(eq(services.id, serviceId), eq(services.property_id, propertyId)));
  assertFound(service, 'Service not found');
}

/** The price, if it belongs to a service of this property. */
async function assertOwnPrice(executor: Executor, propertyId: string, priceId: string) {
  const [row] = await executor
    .select({ id: servicePrices.id, service_id: servicePrices.service_id })
    .from(servicePrices)
    .innerJoin(services, eq(services.id, servicePrices.service_id))
    .where(and(eq(servicePrices.id, priceId), eq(services.property_id, propertyId)));
  assertFound(row, 'Price not found');
  return row;
}

async function writeRates(
  executor: Executor,
  priceId: string,
  rates: { zone: 'total' | 'day' | 'night'; upTo: number | null; rate: number }[],
) {
  await executor.delete(servicePriceRates).where(eq(servicePriceRates.price_id, priceId));
  if (rates.length) {
    await executor
      .insert(servicePriceRates)
      .values(rates.map(r => ({ price_id: priceId, zone: r.zone, up_to: r.upTo, rate: r.rate })));
  }
}

/** Creates the price of a service on a date, or replaces the one already on that date. */
async function upsertPrice(
  executor: Executor,
  serviceId: string,
  validFrom: string,
  price: {
    fixedAmount: number | null;
    rates: { zone: 'total' | 'day' | 'night'; upTo: number | null; rate: number }[];
  },
) {
  const [existing] = await executor
    .select({ id: servicePrices.id })
    .from(servicePrices)
    .where(and(eq(servicePrices.service_id, serviceId), eq(servicePrices.valid_from, validFrom)));
  let priceId = existing?.id;
  if (priceId) {
    await executor
      .update(servicePrices)
      .set({ fixed_amount: price.fixedAmount })
      .where(eq(servicePrices.id, priceId));
  } else {
    const [created] = await executor
      .insert(servicePrices)
      .values({ service_id: serviceId, valid_from: validFrom, fixed_amount: price.fixedAmount })
      .returning({ id: servicePrices.id });
    priceId = created?.id;
  }
  assertFound(priceId, 'Price not saved');
  await writeRates(executor, priceId, price.rates);
  return priceId;
}

// --- Meters ---

export async function createMeter(actor: Actor, data: MeterCreateSchema) {
  await ensureOwner(actor.userId, actor.propertyId);
  const [meter] = await db
    .insert(meters)
    .values({
      property_id: actor.propertyId,
      kind: data.kind,
      name: data.name,
      unit: data.unit,
      zones: data.zones,
    })
    .returning({ id: meters.id });
  assertFound(meter, 'Meter not created');
  await audit(actor, AUDIT_ACTIONS.METER_CREATE, 'meter', meter.id, { name: data.name });
  return { id: meter.id };
}

export async function updateMeter(actor: Actor, meterId: string, data: MeterUpdateSchema) {
  await ensureOwner(actor.userId, actor.propertyId);
  const [meter] = await db
    .update(meters)
    .set({ name: data.name })
    .where(and(eq(meters.id, meterId), eq(meters.property_id, actor.propertyId)))
    .returning({ id: meters.id });
  assertFound(meter, 'Meter not found');
  await audit(actor, AUDIT_ACTIONS.METER_UPDATE, 'meter', meterId, { name: data.name });
  return { success: true };
}

/** Hides a meter; its readings stay. Refused while an active service bills from it. */
export async function archiveMeter(actor: Actor, meterId: string) {
  await ensureOwner(actor.userId, actor.propertyId);
  const [own] = await db
    .select({ id: meters.id })
    .from(meters)
    .where(and(eq(meters.id, meterId), eq(meters.property_id, actor.propertyId)));
  assertFound(own, 'Meter not found');
  const [inUse] = await db
    .select({ id: services.id })
    .from(services)
    .where(and(eq(services.meter_id, meterId), isNull(services.archived_at)))
    .limit(1);
  if (inUse) conflict('A service still bills from this meter');
  const [meter] = await db
    .update(meters)
    .set({ archived_at: new Date() })
    .where(and(eq(meters.id, meterId), eq(meters.property_id, actor.propertyId)))
    .returning({ id: meters.id });
  assertFound(meter, 'Meter not found');
  await audit(actor, AUDIT_ACTIONS.METER_ARCHIVE, 'meter', meterId);
  return { success: true };
}

// --- Services ---

export async function createService(actor: Actor, data: ServiceCreateSchema) {
  await ensureOwner(actor.userId, actor.propertyId);
  const id = await db.transaction(async tx => {
    if (data.billing === 'meter' && data.meterId)
      await assertOwnMeter(tx, actor.propertyId, data.meterId);
    const [service] = await tx
      .insert(services)
      .values({
        property_id: actor.propertyId,
        kind: data.kind,
        name: data.name,
        billing: data.billing,
        meter_id: data.billing === 'meter' ? data.meterId : null,
        unit_basis: data.billing === 'per_unit' ? data.unitBasis : null,
      })
      .returning({ id: services.id });
    assertFound(service, 'Service not created');
    if (data.price) await upsertPrice(tx, service.id, data.price.validFrom, data.price);
    return service.id;
  });
  await audit(actor, AUDIT_ACTIONS.SERVICE_CREATE, 'service', id, {
    kind: data.kind,
    name: data.name,
  });
  return { id };
}

export async function updateService(actor: Actor, serviceId: string, data: ServiceUpdateSchema) {
  await ensureOwner(actor.userId, actor.propertyId);
  await db.transaction(async tx => {
    await assertOwnService(tx, actor.propertyId, serviceId);
    if (data.meterId) await assertOwnMeter(tx, actor.propertyId, data.meterId);
    const set = {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.meterId !== undefined && { meter_id: data.meterId }),
      ...(data.unitBasis !== undefined && { unit_basis: data.unitBasis }),
    };
    if (Object.keys(set).length) {
      await tx.update(services).set(set).where(eq(services.id, serviceId));
    }
  });
  await audit(actor, AUDIT_ACTIONS.SERVICE_UPDATE, 'service', serviceId, data);
  return { success: true };
}

/** Hides a service from new months; past months keep their money. */
export async function archiveService(actor: Actor, serviceId: string) {
  await ensureOwner(actor.userId, actor.propertyId);
  const [service] = await db
    .update(services)
    .set({ archived_at: new Date() })
    .where(and(eq(services.id, serviceId), eq(services.property_id, actor.propertyId)))
    .returning({ id: services.id });
  assertFound(service, 'Service not found');
  await audit(actor, AUDIT_ACTIONS.SERVICE_ARCHIVE, 'service', serviceId);
  return { success: true };
}

// --- Prices ---

/** "New prices from a date": one price per listed service; a price already on that date is replaced. */
export async function setPricesFromDate(actor: Actor, data: PricesFromDateSchema) {
  await ensureOwner(actor.userId, actor.propertyId);
  const serviceIds = [...new Set(data.prices.map(p => p.serviceId))];
  if (serviceIds.length !== data.prices.length) badRequest('Each service may appear once');
  await db.transaction(async tx => {
    const own = await tx
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.property_id, actor.propertyId), inArray(services.id, serviceIds)));
    if (own.length !== serviceIds.length) badRequest('Service not found in this property');
    for (const p of data.prices) await upsertPrice(tx, p.serviceId, data.validFrom, p);
  });
  await audit(actor, AUDIT_ACTIONS.PRICES_SET, 'service_price', data.validFrom, {
    validFrom: data.validFrom,
    services: serviceIds.length,
  });
  return { success: true };
}

export async function updatePrice(actor: Actor, priceId: string, data: PriceUpdateSchema) {
  await ensureOwner(actor.userId, actor.propertyId);
  await db.transaction(async tx => {
    const price = await assertOwnPrice(tx, actor.propertyId, priceId);
    if (data.validFrom) {
      const [clash] = await tx
        .select({ id: servicePrices.id })
        .from(servicePrices)
        .where(
          and(
            eq(servicePrices.service_id, price.service_id),
            eq(servicePrices.valid_from, data.validFrom),
          ),
        );
      if (clash && clash.id !== priceId) conflict('This service already has a price on that date');
    }
    const set = {
      ...(data.validFrom !== undefined && { valid_from: data.validFrom }),
      ...(data.fixedAmount !== undefined && { fixed_amount: data.fixedAmount }),
    };
    if (Object.keys(set).length)
      await tx.update(servicePrices).set(set).where(eq(servicePrices.id, priceId));
    if (data.rates) await writeRates(tx, priceId, data.rates);
  });
  await audit(actor, AUDIT_ACTIONS.PRICE_UPDATE, 'service_price', priceId, data);
  return { success: true };
}

export async function deletePrice(actor: Actor, priceId: string) {
  await ensureOwner(actor.userId, actor.propertyId);
  await assertOwnPrice(db, actor.propertyId, priceId);
  await db.delete(servicePrices).where(eq(servicePrices.id, priceId));
  await audit(actor, AUDIT_ACTIONS.PRICE_DELETE, 'service_price', priceId);
  return { success: true };
}

// --- Property units ---

export async function updatePropertyUnits(actor: Actor, data: PropertyUnitsSchema) {
  await ensureOwner(actor.userId, actor.propertyId);
  await db
    .update(properties)
    .set({ residents: data.residents, area_m2: data.areaM2 })
    .where(eq(properties.id, actor.propertyId));
  await audit(actor, AUDIT_ACTIONS.PROPERTY_UNITS, 'property', actor.propertyId, data);
  return { success: true };
}

export default {
  getPropertyServices,
  createMeter,
  updateMeter,
  archiveMeter,
  createService,
  updateService,
  archiveService,
  setPricesFromDate,
  updatePrice,
  deletePrice,
  updatePropertyUnits,
};
