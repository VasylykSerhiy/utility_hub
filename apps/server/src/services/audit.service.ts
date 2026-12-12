import { count, desc, eq } from 'drizzle-orm';

import { db } from '../db';
import { auditLog } from '../db/schema';

export const AUDIT_ACTIONS = {
  PROPERTY_CREATE: 'property.create',
  PROPERTY_UPDATE: 'property.update',
  PROPERTY_DELETE: 'property.delete',
  READING_CREATE: 'reading.create',
  READING_UPDATE: 'reading.update',
  READING_DELETE: 'reading.delete',
  MEMBER_ADD: 'member.add',
  MEMBER_REMOVE: 'member.remove',
  MEMBER_ROLE_CHANGE: 'member.role_change',
  METER_CREATE: 'meter.create',
  METER_UPDATE: 'meter.update',
  METER_ARCHIVE: 'meter.archive',
  SERVICE_CREATE: 'service.create',
  SERVICE_UPDATE: 'service.update',
  SERVICE_ARCHIVE: 'service.archive',
  PRICES_SET: 'prices.set',
  PRICE_UPDATE: 'price.update',
  PRICE_DELETE: 'price.delete',
  PROPERTY_UNITS: 'property.units',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export type AuditDetails = Record<string, unknown>;

export const insertAuditLog = async (params: {
  userId: string;
  propertyId: string;
  action: AuditAction;
  entityType?: string;
  entityId?: string;
  details?: AuditDetails;
  actorEmail?: string;
}): Promise<void> => {
  const { userId, propertyId, action, entityType, entityId, details, actorEmail } = params;
  const mergedDetails: AuditDetails = {
    ...(details ?? {}),
    ...(actorEmail && { actor_email: actorEmail }),
  };
  try {
    await db.insert(auditLog).values({
      property_id: propertyId,
      user_id: userId,
      action,
      entity_type: entityType ?? null,
      entity_id: entityId ?? null,
      details: mergedDetails,
    });
  } catch (error) {
    console.error('audit_log insert failed:', error);
  }
};

export type AuditLogEntry = {
  id: string;
  propertyId: string;
  userId: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  details: Record<string, unknown>;
  createdAt: Date;
};

export const getAuditLog = async (
  propertyId: string,
  page: number,
  pageSize: number,
): Promise<{
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  data: AuditLogEntry[];
}> => {
  const [{ total }] = await db
    .select({ total: count() })
    .from(auditLog)
    .where(eq(auditLog.property_id, propertyId));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .select()
    .from(auditLog)
    .where(eq(auditLog.property_id, propertyId))
    .orderBy(desc(auditLog.created_at))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const data = rows.map(r => ({
    id: r.id,
    propertyId: r.property_id,
    userId: r.user_id,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    details: r.details ?? {},
    createdAt: r.created_at,
  }));

  return { page, pageSize, total, totalPages, data };
};

export default {
  insertAuditLog,
  getAuditLog,
  AUDIT_ACTIONS,
};
