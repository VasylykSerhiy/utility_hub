import { and, eq } from 'drizzle-orm';

import { db } from '../db';
import { properties, propertyMembers } from '../db/schema';
import { assertFound, forbidden } from '../utils/http-errors';

export type PropertyAccessRole = 'owner' | 'admin' | 'viewer';

export const getPropertyAccess = async (
  userId: string,
  propertyId: string,
): Promise<PropertyAccessRole | null> => {
  const [property] = await db
    .select({ user_id: properties.user_id })
    .from(properties)
    .where(eq(properties.id, propertyId));
  if (property?.user_id === userId) return 'owner';
  const [member] = await db
    .select({ role: propertyMembers.role })
    .from(propertyMembers)
    .where(and(eq(propertyMembers.property_id, propertyId), eq(propertyMembers.user_id, userId)));
  return member ? member.role : null;
};

/** UA: Дозволити тільки тому, хто може керувати об'єктом (власник або адмін). EN: Allow only those who can manage the property (owner or admin). */
export const ensureOwner = async (userId: string, propertyId: string): Promise<void> => {
  const role = await getPropertyAccess(userId, propertyId);
  if (role !== 'owner' && role !== 'admin') {
    forbidden('Property not found or access denied');
  }
};

/** UA: Дозволити тільки власнику об'єкта (для керування учасниками). EN: Allow only property owner (for managing members). */
export const ensureStrictOwner = async (userId: string, propertyId: string): Promise<void> => {
  const role = await getPropertyAccess(userId, propertyId);
  if (role !== 'owner') {
    forbidden('Only the property owner can manage members');
  }
};

export const ensureCanAccessProperty = async (
  userId: string,
  propertyId: string,
): Promise<PropertyAccessRole> => {
  const role = await getPropertyAccess(userId, propertyId);
  assertFound(role, 'Property not found');
  return role;
};
