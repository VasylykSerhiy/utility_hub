import { and, count, desc, eq, lte } from 'drizzle-orm';

import { db } from '../db';
import { tariffs } from '../db/schema';
import { mapTariffToFrontend } from '../mappers/property.mappers';
import { ensureCanAccessProperty } from './property-access.service';

const toDateParam = (date: string | Date) =>
  date instanceof Date ? date.toISOString().slice(0, 10) : date.slice(0, 10);

export const findTariffForDate = async (propertyId: string, date: string | Date) => {
  const [row] = await db
    .select()
    .from(tariffs)
    .where(and(eq(tariffs.property_id, propertyId), lte(tariffs.start_date, toDateParam(date))))
    .orderBy(desc(tariffs.start_date))
    .limit(1);

  return row ?? null;
};

export const getLatestTariffRow = async (propertyId: string) => {
  const [row] = await db
    .select()
    .from(tariffs)
    .where(eq(tariffs.property_id, propertyId))
    .orderBy(desc(tariffs.start_date))
    .limit(1);

  return row ?? null;
};

export const getLastTariff = async (userId: string, propertyId: string) => {
  await ensureCanAccessProperty(userId, propertyId);

  const row = await getLatestTariffRow(propertyId);
  return row ? mapTariffToFrontend(row) : null;
};

export const getTariffs = async ({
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

  const [{ total }] = await db
    .select({ total: count() })
    .from(tariffs)
    .where(eq(tariffs.property_id, propertyId));

  const rows = await db
    .select()
    .from(tariffs)
    .where(eq(tariffs.property_id, propertyId))
    .orderBy(desc(tariffs.start_date))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    data: rows.map(mapTariffToFrontend),
    total,
    page,
    totalPages: Math.ceil(total / pageSize),
  };
};

export default {
  findTariffForDate,
  getLastTariff,
  getTariffs,
};
