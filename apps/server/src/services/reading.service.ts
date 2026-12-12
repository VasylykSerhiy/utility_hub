import type { MonthSchema } from '@workspace/utils';
import { and, count, desc, eq, inArray } from 'drizzle-orm';

import { db } from '../db';
import { properties, readings, readingsStats } from '../db/schema';
import { mapFormDataToDb, mapReadingToFrontend } from '../mappers/property.mappers';
import { assertFound, notFound, serverError } from '../utils/http-errors';
import { AUDIT_ACTIONS, insertAuditLog } from './audit.service';
import { ensureCanAccessProperty, ensureOwner } from './property-access.service';
import { getCostsByReading, syncPropertyServiceModel } from './service-model.service';
import { findTariffForDate } from './tariff.service';

/** UA: Колонки заміни лічильника в таблиці readings (view їх не повертає). EN: Replacement columns in readings table (view does not return them). */
const replacementColumns = {
  electricity_baseline_single: readings.electricity_baseline_single,
  electricity_baseline_day: readings.electricity_baseline_day,
  electricity_baseline_night: readings.electricity_baseline_night,
  electricity_old_final_single: readings.electricity_old_final_single,
  electricity_old_final_day: readings.electricity_old_final_day,
  electricity_old_final_night: readings.electricity_old_final_night,
  water_baseline: readings.water_baseline,
  water_old_final: readings.water_old_final,
  gas_baseline: readings.gas_baseline,
  gas_old_final: readings.gas_old_final,
};

export const getReadingStats = async (readingId: string, propertyId?: string) => {
  const [row] = await db
    .select()
    .from(readingsStats)
    .where(
      propertyId
        ? and(eq(readingsStats.id, readingId), eq(readingsStats.property_id, propertyId))
        : eq(readingsStats.id, readingId),
    );
  return row ?? null;
};

export const getPropertyElectricityType = async (propertyId: string) => {
  const [row] = await db
    .select({ electricity_type: properties.electricity_type })
    .from(properties)
    .where(eq(properties.id, propertyId));
  return row?.electricity_type ?? null;
};

/** UA: Доповнює рядок з view полями заміни з таблиці readings. EN: Enriches view row with replacement columns from readings table. */
export async function enrichWithReplacement<T extends Record<string, unknown>>(
  viewRow: T,
  readingId: string,
): Promise<T> {
  const [raw] = await db
    .select(replacementColumns)
    .from(readings)
    .where(eq(readings.id, readingId));
  if (!raw) return viewRow;
  return { ...viewRow, ...raw } as T;
}

/** UA: Доповнює масив рядків з view полями заміни з readings. EN: Enriches view rows with replacement columns from readings. */
export async function enrichRowsWithReplacement<T extends Record<string, unknown> & { id: string }>(
  viewRows: T[] | null,
): Promise<T[]> {
  if (!viewRows?.length) return viewRows ?? [];
  const ids = viewRows.map(r => r.id);
  const rawRows = await db
    .select({ id: readings.id, ...replacementColumns })
    .from(readings)
    .where(inArray(readings.id, ids));
  if (!rawRows?.length) return viewRows;
  const byId = new Map(rawRows.map(r => [r.id, r]));
  return viewRows.map(row => {
    const replacement = byId.get(row.id);
    return (replacement ? { ...row, ...replacement } : row) as T;
  });
}

const getMonths = async ({
  userId,
  propertyId,
  page = 1,
  pageSize = 10,
}: {
  userId: string;
  propertyId: string;
  page: number;
  pageSize: number;
}) => {
  await ensureCanAccessProperty(userId, propertyId);

  const electricityType = (await getPropertyElectricityType(propertyId)) || 'single';

  const [{ total }] = await db
    .select({ total: count() })
    .from(readings)
    .where(eq(readings.property_id, propertyId));

  const rows = await db
    .select()
    .from(readingsStats)
    .where(eq(readingsStats.property_id, propertyId))
    .orderBy(desc(readingsStats.date))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const rowsWithReplacement = await enrichRowsWithReplacement(rows);
  const costs = await getCostsByReading([propertyId]);
  const resultData = await Promise.all(
    rowsWithReplacement.map(async r => {
      const tariff = await findTariffForDate(propertyId, r.date);
      return mapReadingToFrontend(r, tariff, electricityType, costs.get(r.id));
    }),
  );

  return {
    data: resultData,
    total,
    page,
    totalPages: Math.ceil(total / pageSize),
  };
};

interface GetMonthParams {
  userId: string;
  propertyId: string;
  monthId: string;
}

const getMonth = async ({ userId, propertyId, monthId }: GetMonthParams) => {
  await ensureCanAccessProperty(userId, propertyId);

  const electricityType = await getPropertyElectricityType(propertyId);
  if (!electricityType) notFound('Property not found');

  const reading = await getReadingStats(monthId, propertyId);
  assertFound(reading, 'Reading record not found');

  const readingEnriched = await enrichWithReplacement(reading, monthId);
  const tariff = await findTariffForDate(propertyId, readingEnriched.date);
  const costs = await getCostsByReading([propertyId]);

  return mapReadingToFrontend(readingEnriched, tariff, electricityType, costs.get(monthId));
};

const createMonth = async ({
  userId,
  propertyId,
  data,
  actorEmail,
}: {
  userId: string;
  propertyId: string;
  data: MonthSchema;
  actorEmail?: string;
}) => {
  await ensureOwner(userId, propertyId);

  const electricityType = await getPropertyElectricityType(propertyId);
  if (!electricityType) notFound('Property not found');

  const insertPayload = mapFormDataToDb(data, propertyId);
  const newReading = await db.transaction(async tx => {
    const [inserted] = await tx
      .insert(readings)
      .values({
        ...insertPayload,
        property_id: propertyId,
        date: new Date(data.date),
        water: data.meters.water ?? 0,
        gas: data.meters.gas ?? 0,
        ...(data.meters.electricity?.type === 'single'
          ? {
              electricity_single: data.meters.electricity.single,
            }
          : {
              electricity_day: data.meters.electricity?.day ?? 0,
              electricity_night: data.meters.electricity?.night ?? 0,
            }),
      })
      .returning();
    if (inserted) await syncPropertyServiceModel(tx, propertyId);
    return inserted;
  });

  if (!newReading) serverError('Failed to create month');

  const readingWithStats = await getReadingStats(newReading.id);
  const rowToMap = readingWithStats
    ? await enrichWithReplacement(readingWithStats, newReading.id)
    : newReading;
  const tariff = await findTariffForDate(propertyId, data.date);

  await insertAuditLog({
    userId,
    propertyId,
    action: AUDIT_ACTIONS.READING_CREATE,
    entityType: 'reading',
    entityId: newReading.id,
    details: { date: data.date },
    actorEmail,
  });
  const costs = await getCostsByReading([propertyId]);
  return mapReadingToFrontend(rowToMap, tariff, electricityType, costs.get(newReading.id));
};

const editMonth = async ({
  userId,
  propertyId,
  monthId,
  data,
  actorEmail,
}: {
  userId: string;
  propertyId: string;
  monthId: string;
  data: Partial<MonthSchema>;
  actorEmail?: string;
}) => {
  await ensureOwner(userId, propertyId);

  const { date, ...updatePayload } = mapFormDataToDb(data);

  if (date !== undefined || Object.keys(updatePayload).length > 0) {
    await db.transaction(async tx => {
      await tx
        .update(readings)
        .set({
          ...updatePayload,
          ...(date !== undefined && { date: new Date(date) }),
        })
        .where(and(eq(readings.id, monthId), eq(readings.property_id, propertyId)));
      await syncPropertyServiceModel(tx, propertyId);
    });
  }

  const readingWithStats = await getReadingStats(monthId, propertyId);
  if (!readingWithStats) {
    serverError('Failed to load updated reading');
  }

  const readingEnriched = await enrichWithReplacement(readingWithStats, monthId);
  const electricityType = await getPropertyElectricityType(propertyId);
  const tariff = await findTariffForDate(propertyId, readingEnriched.date);

  await insertAuditLog({
    userId,
    propertyId,
    action: AUDIT_ACTIONS.READING_UPDATE,
    entityType: 'reading',
    entityId: monthId,
    actorEmail,
  });
  const costs = await getCostsByReading([propertyId]);
  return mapReadingToFrontend(readingEnriched, tariff, electricityType, costs.get(monthId));
};

const deleteMonth = async ({
  userId,
  propertyId,
  monthId,
  actorEmail,
}: {
  userId: string;
  propertyId: string;
  monthId: string;
  actorEmail?: string;
}) => {
  await ensureOwner(userId, propertyId);

  const deleted = await db.transaction(async tx => {
    const [row] = await tx
      .delete(readings)
      .where(and(eq(readings.id, monthId), eq(readings.property_id, propertyId)))
      .returning({ id: readings.id });
    if (row) await syncPropertyServiceModel(tx, propertyId);
    return row;
  });

  if (!deleted) {
    notFound('Month not found or access denied');
  }

  await insertAuditLog({
    userId,
    propertyId,
    action: AUDIT_ACTIONS.READING_DELETE,
    entityType: 'reading',
    entityId: monthId,
    actorEmail,
  });
  return { success: true };
};

export default { getMonth, getMonths, createMonth, editMonth, deleteMonth };
