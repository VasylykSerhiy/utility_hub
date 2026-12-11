import type { CreatePropertySchema, UpdatePropertySchema } from '@workspace/utils';
import { and, asc, desc, eq, gte, inArray, isNull } from 'drizzle-orm';

import { supabase } from '../configs/supabase';
import { db } from '../db';
import { properties, propertyMembers, readingsStats, tariffs } from '../db/schema';
import {
  createEmptyReading,
  mapPropertyToFrontend,
  mapReadingToFrontend,
  mapTariffToFrontend,
} from '../mappers/property.mappers';
import { assertFound, badRequest, conflict, notFound, serverError } from '../utils/http-errors';
import { getPgErrorCode, PG_UNIQUE_VIOLATION } from '../utils/pg-error';
import { AUDIT_ACTIONS, insertAuditLog } from './audit.service';
import { ensureCanAccessProperty, ensureOwner, ensureStrictOwner } from './property-access.service';
import {
  enrichRowsWithReplacement,
  enrichWithReplacement,
  getPropertyElectricityType,
} from './reading.service';
import { findTariffForDate, getLatestTariffRow } from './tariff.service';

type PropertyRow = typeof properties.$inferSelect;

type TariffRow = typeof tariffs.$inferSelect;

const buildMergedTariffInsert = ({
  propertyId,
  startDate,
  electricityType,
  tariffs,
  fixedCosts,
  currentTariff,
}: {
  propertyId: string;
  startDate: string;
  electricityType: 'single' | 'double';
  tariffs: UpdatePropertySchema['tariffs'];
  fixedCosts: UpdatePropertySchema['fixedCosts'];
  currentTariff: TariffRow | null;
}) => {
  const base = {
    property_id: propertyId,
    start_date: startDate,
    rate_water: tariffs?.water ?? currentTariff?.rate_water ?? 0,
    rate_gas: tariffs?.gas ?? currentTariff?.rate_gas ?? 0,
    fixed_internet: fixedCosts?.internet ?? currentTariff?.fixed_internet ?? 0,
    fixed_maintenance: fixedCosts?.maintenance ?? currentTariff?.fixed_maintenance ?? 0,
    fixed_gas_delivery: fixedCosts?.gas_delivery ?? currentTariff?.fixed_gas_delivery ?? 0,
  };

  if (electricityType === 'single') {
    return {
      ...base,
      rate_electricity_single:
        tariffs?.electricity?.type === 'single'
          ? tariffs.electricity.single
          : (currentTariff?.rate_electricity_single ?? 0),
      rate_electricity_day: 0,
      rate_electricity_night: 0,
    };
  }

  return {
    ...base,
    rate_electricity_single: 0,
    rate_electricity_day:
      tariffs?.electricity?.type === 'double'
        ? tariffs.electricity.day
        : (currentTariff?.rate_electricity_day ?? 0),
    rate_electricity_night:
      tariffs?.electricity?.type === 'double'
        ? tariffs.electricity.night
        : (currentTariff?.rate_electricity_night ?? 0),
  };
};

const updatePropertyElectricityType = async (
  propertyId: string,
  electricityType: 'single' | 'double' | undefined,
): Promise<void> => {
  if (!electricityType) return;

  await db
    .update(properties)
    .set({ electricity_type: electricityType })
    .where(eq(properties.id, propertyId));
};

const replacePropertyTariff = async (
  propertyId: string,
  property: Pick<PropertyRow, 'electricity_type'>,
  tariffInput: UpdatePropertySchema['tariffs'],
  fixedCosts: UpdatePropertySchema['fixedCosts'],
): Promise<void> => {
  const currentTariff = await getLatestTariffRow(propertyId);
  const today = new Date().toISOString().slice(0, 10);

  const resolvedElectricityType =
    tariffInput?.electricity?.type ?? property.electricity_type ?? 'single';

  await db.transaction(async tx => {
    await tx
      .update(tariffs)
      .set({ end_date: today })
      .where(and(eq(tariffs.property_id, propertyId), isNull(tariffs.end_date)));

    await tx.insert(tariffs).values(
      buildMergedTariffInsert({
        propertyId,
        startDate: today,
        electricityType: resolvedElectricityType,
        tariffs: tariffInput,
        fixedCosts,
        currentTariff,
      }),
    );
  });
};

const fetchPropertyWithDetails = async (prop: PropertyRow) => {
  const electricityType = prop.electricity_type ?? 'single';
  const [lastReading] = await db
    .select()
    .from(readingsStats)
    .where(eq(readingsStats.property_id, prop.id))
    .orderBy(desc(readingsStats.date))
    .limit(1);

  let historicalTariff = null;
  let lastReadingEnriched = lastReading;
  if (lastReading) {
    historicalTariff = await findTariffForDate(prop.id, lastReading.date);
    lastReadingEnriched = await enrichWithReplacement(lastReading, lastReading.id);
  }

  const currentTariff = await getLatestTariffRow(prop.id);

  const mappedLastReading = lastReadingEnriched
    ? mapReadingToFrontend(lastReadingEnriched, historicalTariff, electricityType)
    : createEmptyReading(electricityType, prop.id);

  const mappedCurrentTariff = currentTariff ? mapTariffToFrontend(currentTariff) : null;

  return mapPropertyToFrontend(prop, mappedLastReading, mappedCurrentTariff);
};

const getProperties = async (userId: string) => {
  const owned = await db
    .select()
    .from(properties)
    .where(eq(properties.user_id, userId))
    .orderBy(desc(properties.created_at));

  const memberRows = await db
    .select({ property_id: propertyMembers.property_id, role: propertyMembers.role })
    .from(propertyMembers)
    .where(eq(propertyMembers.user_id, userId));

  const uniqueMemberIds = [...new Set(memberRows.map(r => r.property_id))];
  const memberRoleByPropertyId = new Map<string, 'viewer' | 'admin'>(
    memberRows.map(r => [r.property_id, r.role === 'admin' ? 'admin' : 'viewer']),
  );

  const shared =
    uniqueMemberIds.length > 0
      ? await db.select().from(properties).where(inArray(properties.id, uniqueMemberIds))
      : [];

  const ownedWithRole = await Promise.all(
    owned.map(async prop => {
      const mapped = await fetchPropertyWithDetails(prop);
      return { ...mapped, role: 'owner' as const };
    }),
  );

  const sharedWithRole = await Promise.all(
    shared.map(async prop => {
      const mapped = await fetchPropertyWithDetails(prop);
      const role = memberRoleByPropertyId.get(prop.id) ?? 'viewer';
      return { ...mapped, role };
    }),
  );

  return [...ownedWithRole, ...sharedWithRole];
};

const getProperty = async (userId: string, propertyId: string) => {
  const role = await ensureCanAccessProperty(userId, propertyId);

  const [property] = await db.select().from(properties).where(eq(properties.id, propertyId));
  if (!property) notFound('Property not found');

  const mapped = await fetchPropertyWithDetails(property);
  return { ...mapped, role };
};

const createProperty = async ({
  userId,
  data,
  actorEmail,
}: {
  userId: string;
  data: CreatePropertySchema;
  actorEmail?: string;
}) => {
  const { tariffs: tariffInput, fixedCosts, ...propData } = data;

  const newProp = await db.transaction(async tx => {
    const [created] = await tx
      .insert(properties)
      .values({
        user_id: userId,
        name: propData.name,
        electricity_type: tariffInput.electricity.type,
      })
      .returning();

    await tx.insert(tariffs).values({
      property_id: created.id,
      start_date: '1900-01-01',
      ...(tariffInput.electricity.type === 'single' && {
        rate_electricity_single: tariffInput.electricity.single,
        rate_electricity_day: 0,
        rate_electricity_night: 0,
      }),
      ...(tariffInput.electricity.type === 'double' && {
        rate_electricity_single: 0,
        rate_electricity_day: tariffInput.electricity.day,
        rate_electricity_night: tariffInput.electricity.night,
      }),
      rate_water: tariffInput.water || 0,
      rate_gas: tariffInput.gas || 0,
      fixed_internet: fixedCosts?.internet || 0,
      fixed_maintenance: fixedCosts?.maintenance || 0,
      fixed_gas_delivery: fixedCosts?.gas_delivery || 0,
    });

    return created;
  });

  await insertAuditLog({
    userId,
    propertyId: newProp.id,
    action: AUDIT_ACTIONS.PROPERTY_CREATE,
    entityType: 'property',
    entityId: newProp.id,
    details: { name: propData.name },
    actorEmail,
  });
  return mapPropertyToFrontend(newProp);
};

const updateProperty = async ({
  userId,
  propertyId,
  data,
  actorEmail,
}: {
  userId: string;
  propertyId: string;
  data: UpdatePropertySchema;
  actorEmail?: string;
}) => {
  await ensureOwner(userId, propertyId);

  const [property] = await db
    .select({ id: properties.id, electricity_type: properties.electricity_type })
    .from(properties)
    .where(eq(properties.id, propertyId));

  assertFound(property, 'Property not found');

  const { tariffs: tariffInput, fixedCosts } = data;

  await updatePropertyElectricityType(propertyId, tariffInput?.electricity?.type);

  if (tariffInput || fixedCosts) {
    await replacePropertyTariff(propertyId, property, tariffInput, fixedCosts);
  }

  await insertAuditLog({
    userId,
    propertyId,
    action: AUDIT_ACTIONS.PROPERTY_UPDATE,
    entityType: 'property',
    entityId: propertyId,
    actorEmail,
  });
  return { success: true };
};

const deleteProperty = async ({
  userId,
  propertyId,
  actorEmail,
}: {
  userId: string;
  propertyId: string;
  actorEmail?: string;
}) => {
  await ensureOwner(userId, propertyId);

  const [deleted] = await db
    .delete(properties)
    .where(eq(properties.id, propertyId))
    .returning({ id: properties.id });

  if (!deleted) {
    notFound('Property not found or access denied');
  }

  await insertAuditLog({
    userId,
    propertyId,
    action: AUDIT_ACTIONS.PROPERTY_DELETE,
    entityType: 'property',
    entityId: propertyId,
    actorEmail,
  });
  return { success: true };
};

const getMetrics = async ({ userId, propertyId }: { userId: string; propertyId: string }) => {
  await ensureCanAccessProperty(userId, propertyId);

  const today = new Date();
  const oneYearAgo = new Date(today.getFullYear() - 1, today.getMonth() - 1, 1).toISOString();

  const electricityType = (await getPropertyElectricityType(propertyId)) || 'single';

  const readings = await db
    .select()
    .from(readingsStats)
    .where(
      and(eq(readingsStats.property_id, propertyId), gte(readingsStats.date, new Date(oneYearAgo))),
    )
    .orderBy(asc(readingsStats.date));

  const readingsEnriched = await enrichRowsWithReplacement(readings);
  return await Promise.all(
    readingsEnriched.map(async r => {
      const tariff = await findTariffForDate(propertyId, r.date);
      return mapReadingToFrontend(r, tariff, electricityType);
    }),
  );
};

/** UA: Список учасників об'єкта (лише власник може переглядати/керувати). EN: List property members (owner only). */
const getPropertyMembers = async (userId: string, propertyId: string) => {
  await ensureStrictOwner(userId, propertyId);

  const rows = await db
    .select()
    .from(propertyMembers)
    .where(eq(propertyMembers.property_id, propertyId))
    .orderBy(desc(propertyMembers.created_at));

  return rows.map(r => ({
    id: r.id,
    propertyId: r.property_id,
    userId: r.user_id,
    role: (r.role === 'admin' ? 'admin' : 'viewer') as 'admin' | 'viewer',
    createdAt: r.created_at,
    email: r.invited_email ?? undefined,
  }));
};

/** UA: Знайти user id за email через Auth Admin (listUsers + пошук). EN: Resolve user id by email via Auth Admin. */
const findUserIdByEmail = async (email: string): Promise<string> => {
  const normalized = email.trim().toLowerCase();
  if (!normalized) badRequest('Email is required');
  let page = 1;
  const perPage = 500;
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) serverError('Failed to search users', error);
    const users = data?.users ?? [];
    const found = users.find(u => (u.email ?? '').toLowerCase() === normalized);
    if (found) return found.id;
    if (users.length < perPage) break;
    page += 1;
  }
  notFound('User with this email not found');
  return '';
};

const MEMBER_ROLES = ['viewer', 'admin'] as const;
type MemberRole = (typeof MEMBER_ROLES)[number];

/** UA: Додати учасника за email або за user ID; роль за замовчуванням viewer. EN: Add member by email or userId; default role viewer. */
const addPropertyMember = async ({
  userId,
  propertyId,
  email,
  memberUserId,
  role = 'viewer',
  actorEmail,
}: {
  userId: string;
  propertyId: string;
  email?: string;
  memberUserId?: string;
  role?: MemberRole;
  actorEmail?: string;
}) => {
  await ensureStrictOwner(userId, propertyId);
  if (!MEMBER_ROLES.includes(role)) badRequest('Role must be viewer or admin');

  const hasEmail = Boolean(email?.trim());
  const hasUserId = Boolean(memberUserId?.trim());
  if (hasEmail === hasUserId) {
    badRequest('Provide either email or userId');
  }

  let invitedEmail: string | null = null;

  const resolveTargetUserId = async (): Promise<string> => {
    if (hasEmail && email) {
      const emailTrimmed = email.trim();
      invitedEmail = emailTrimmed.toLowerCase();
      return findUserIdByEmail(emailTrimmed);
    }

    if (hasUserId && memberUserId) {
      const resolvedUserId = memberUserId.trim();
      const { data: authUser, error: authError } =
        await supabase.auth.admin.getUserById(resolvedUserId);
      if (authError || !authUser?.user) notFound('User not found');
      return resolvedUserId;
    }

    badRequest('Provide either email or userId');
  };

  const targetUserId = await resolveTargetUserId();

  if (targetUserId === userId) badRequest('Cannot add yourself as member');

  const [property] = await db
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.id, propertyId));
  if (!property) notFound('Property not found');

  try {
    await db.insert(propertyMembers).values({
      property_id: propertyId,
      user_id: targetUserId,
      role,
      ...(invitedEmail ? { invited_email: invitedEmail } : {}),
    });
  } catch (error) {
    if (getPgErrorCode(error) === PG_UNIQUE_VIOLATION) conflict('User is already a member');
    serverError('Failed to add member', error);
  }

  await insertAuditLog({
    userId,
    propertyId,
    action: AUDIT_ACTIONS.MEMBER_ADD,
    entityType: 'member',
    entityId: targetUserId,
    details: { role, ...(invitedEmail ? { email: invitedEmail } : {}) },
    actorEmail,
  });
  return { success: true };
};

/** UA: Змінити роль учасника (viewer | admin). Лише власник. EN: Update member role. Owner only. */
const updatePropertyMemberRole = async ({
  userId,
  propertyId,
  memberUserId,
  role,
  actorEmail,
}: {
  userId: string;
  propertyId: string;
  memberUserId: string;
  role: MemberRole;
  actorEmail?: string;
}) => {
  await ensureStrictOwner(userId, propertyId);
  if (!MEMBER_ROLES.includes(role)) badRequest('Role must be viewer or admin');

  const [updatedMember] = await db
    .update(propertyMembers)
    .set({ role })
    .where(
      and(eq(propertyMembers.property_id, propertyId), eq(propertyMembers.user_id, memberUserId)),
    )
    .returning({ id: propertyMembers.id });

  if (!updatedMember) notFound('Member not found');
  await insertAuditLog({
    userId,
    propertyId,
    action: AUDIT_ACTIONS.MEMBER_ROLE_CHANGE,
    entityType: 'member',
    entityId: memberUserId,
    details: { role },
    actorEmail,
  });
  return { success: true };
};

/** UA: Видалити учасника. Лише власник. EN: Remove member. Owner only. */
const removePropertyMember = async ({
  userId,
  propertyId,
  memberUserId,
  actorEmail,
}: {
  userId: string;
  propertyId: string;
  memberUserId: string;
  actorEmail?: string;
}) => {
  await ensureStrictOwner(userId, propertyId);

  const [removedMember] = await db
    .delete(propertyMembers)
    .where(
      and(eq(propertyMembers.property_id, propertyId), eq(propertyMembers.user_id, memberUserId)),
    )
    .returning({ id: propertyMembers.id });

  if (!removedMember) notFound('Member not found');
  await insertAuditLog({
    userId,
    propertyId,
    action: AUDIT_ACTIONS.MEMBER_REMOVE,
    entityType: 'member',
    entityId: memberUserId,
    actorEmail,
  });
  return { success: true };
};

export default {
  getProperties,
  createProperty,
  updateProperty,
  deleteProperty,
  getProperty,
  getMetrics,
  getPropertyMembers,
  addPropertyMember,
  updatePropertyMemberRole,
  removePropertyMember,
};
