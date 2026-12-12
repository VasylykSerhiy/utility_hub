import { z } from 'zod';

/** Kept equal to the database lists in apps/server/src/db/schema.ts (a test checks it). */
export const METER_KINDS = ['electricity', 'water', 'hot_water', 'gas', 'heat', 'other'] as const;
export const METER_UNITS = ['kwh', 'm3', 'gcal', 'unit'] as const;
export const METER_ZONES = ['total', 'day', 'night'] as const;
export const SERVICE_KINDS = [
  'electricity',
  'gas',
  'gas_distribution',
  'water_supply',
  'water_drainage',
  'hot_water',
  'heating',
  'garbage',
  'maintenance',
  'internet',
  'intercom',
  'custom',
] as const;
export const SERVICE_BILLING = ['meter', 'fixed', 'per_unit'] as const;
export const SERVICE_UNIT_BASIS = ['residents', 'area_m2'] as const;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const money = z.coerce.number().nonnegative().max(99_999_999);

export const meterCreateSchema = z.object({
  kind: z.enum(METER_KINDS),
  name: z.string().trim().min(1).max(60),
  unit: z.enum(METER_UNITS),
  zones: z.union([z.literal(1), z.literal(2)]).default(1),
});

export const meterUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60),
});

export const priceRateSchema = z.object({
  zone: z.enum(METER_ZONES).default('total'),
  upTo: z.coerce.number().positive().nullable().default(null),
  rate: z.coerce.number().nonnegative().max(999_999),
});

/** A price from a date: a monthly amount for fixed services, rates for the others. */
export const servicePriceInputSchema = z.object({
  fixedAmount: money.nullable().default(null),
  rates: z.array(priceRateSchema).max(20).default([]),
});

export const servicePriceSchema = servicePriceInputSchema.extend({ validFrom: isoDay });

export const serviceCreateSchema = z
  .object({
    kind: z.enum(SERVICE_KINDS),
    name: z.string().trim().min(1).max(60).nullable().default(null),
    billing: z.enum(SERVICE_BILLING),
    meterId: z.string().uuid().nullable().default(null),
    unitBasis: z.enum(SERVICE_UNIT_BASIS).nullable().default(null),
    price: servicePriceSchema.optional(),
  })
  .refine(s => s.billing !== 'meter' || s.meterId, {
    message: 'A meter service needs a meter',
    path: ['meterId'],
  })
  .refine(s => s.billing !== 'per_unit' || s.unitBasis, {
    message: 'Choose residents or area',
    path: ['unitBasis'],
  })
  .refine(s => s.kind !== 'custom' || s.name, {
    message: 'A custom service needs a name',
    path: ['name'],
  });

export const serviceUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).nullable().optional(),
  meterId: z.string().uuid().optional(),
  unitBasis: z.enum(SERVICE_UNIT_BASIS).optional(),
});

/** "New prices from a date": one entry per service that changed. */
export const pricesFromDateSchema = z.object({
  validFrom: isoDay,
  prices: z
    .array(servicePriceInputSchema.extend({ serviceId: z.string().uuid() }))
    .min(1)
    .max(50),
});

export const priceUpdateSchema = servicePriceInputSchema.partial().extend({
  validFrom: isoDay.optional(),
});

export const propertyUnitsSchema = z.object({
  residents: z.coerce.number().int().min(0).max(100).nullable(),
  areaM2: z.coerce.number().nonnegative().max(100_000).nullable(),
});

export type MeterCreateSchema = z.infer<typeof meterCreateSchema>;
export type MeterUpdateSchema = z.infer<typeof meterUpdateSchema>;
export type PriceRateSchema = z.infer<typeof priceRateSchema>;
export type ServicePriceSchema = z.infer<typeof servicePriceSchema>;
export type ServiceCreateSchema = z.infer<typeof serviceCreateSchema>;
export type ServiceUpdateSchema = z.infer<typeof serviceUpdateSchema>;
export type PricesFromDateSchema = z.infer<typeof pricesFromDateSchema>;
export type PriceUpdateSchema = z.infer<typeof priceUpdateSchema>;
export type PropertyUnitsSchema = z.infer<typeof propertyUnitsSchema>;
