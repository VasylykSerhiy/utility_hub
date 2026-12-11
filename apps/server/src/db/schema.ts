import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  jsonb,
  numeric,
  pgTable,
  pgView,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

const money = (name: string) => numeric(name, { precision: 10, scale: 2 });
const rate = (name: string) => numeric(name, { precision: 10, scale: 4 });
const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).defaultNow();

export const properties = pgTable(
  'properties',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    name: text('name').notNull(),
    electricityType: text('electricity_type', { enum: ['single', 'double'] }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    check('properties_electricity_type_check', sql`${t.electricityType} in ('single', 'double')`),
    index('idx_properties_user_id').on(t.userId),
  ],
);

export const propertyMembers = pgTable(
  'property_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    propertyId: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    role: text('role', { enum: ['viewer', 'admin'] })
      .notNull()
      .default('viewer'),
    invitedEmail: text('invited_email'),
    createdAt: createdAt().notNull(),
  },
  t => [
    unique('property_members_property_id_user_id_key').on(t.propertyId, t.userId),
    check('property_members_role_check', sql`${t.role} in ('viewer', 'admin')`),
    index('idx_property_members_property_id').on(t.propertyId),
    index('idx_property_members_user_id').on(t.userId),
  ],
);

export const readings = pgTable(
  'readings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    propertyId: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    date: timestamp('date', { withTimezone: true }).notNull(),
    electricitySingle: money('electricity_single'),
    electricityDay: money('electricity_day'),
    electricityNight: money('electricity_night'),
    water: money('water').default('0'),
    gas: money('gas').default('0'),
    electricityBaselineSingle: numeric('electricity_baseline_single'),
    electricityBaselineDay: numeric('electricity_baseline_day'),
    electricityBaselineNight: numeric('electricity_baseline_night'),
    electricityOldFinalSingle: numeric('electricity_old_final_single'),
    electricityOldFinalDay: numeric('electricity_old_final_day'),
    electricityOldFinalNight: numeric('electricity_old_final_night'),
    waterBaseline: numeric('water_baseline'),
    waterOldFinal: numeric('water_old_final'),
    gasBaseline: numeric('gas_baseline'),
    gasOldFinal: numeric('gas_old_final'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [index('idx_readings_property_id_date').on(t.propertyId, t.date)],
);

export const tariffs = pgTable(
  'tariffs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    propertyId: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    rateElectricitySingle: rate('rate_electricity_single'),
    rateElectricityDay: rate('rate_electricity_day'),
    rateElectricityNight: rate('rate_electricity_night'),
    rateWater: rate('rate_water').default('0'),
    rateGas: rate('rate_gas').default('0'),
    fixedInternet: money('fixed_internet').default('0'),
    fixedMaintenance: money('fixed_maintenance').default('0'),
    fixedGasDelivery: money('fixed_gas_delivery').default('0'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [index('idx_tariffs_property_id_start_date').on(t.propertyId, t.startDate)],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    propertyId: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    userId: uuid('user_id'),
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    details: jsonb('details').$type<Record<string, unknown>>().default({}),
    createdAt: createdAt().notNull(),
  },
  t => [index('idx_audit_log_property_id_created_at').on(t.propertyId, t.createdAt.desc())],
);

export const readingsStats = pgView('view_readings_stats', {
  id: uuid('id'),
  propertyId: uuid('property_id'),
  date: timestamp('date', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }),
  water: money('water'),
  gas: money('gas'),
  electricitySingle: money('electricity_single'),
  electricityDay: money('electricity_day'),
  electricityNight: money('electricity_night'),
  prevWater: money('prev_water'),
  prevGas: money('prev_gas'),
  prevElectricitySingle: money('prev_electricity_single'),
  prevElectricityDay: money('prev_electricity_day'),
  prevElectricityNight: money('prev_electricity_night'),
  diffWater: money('diff_water'),
  diffGas: money('diff_gas'),
  diffElectricitySingle: money('diff_electricity_single'),
  diffElectricityDay: money('diff_electricity_day'),
  diffElectricityNight: money('diff_electricity_night'),
}).as(sql`
  select
    id,
    property_id,
    date,
    created_at,
    water,
    gas,
    electricity_single,
    electricity_day,
    electricity_night,
    lag(water) over w as prev_water,
    lag(gas) over w as prev_gas,
    lag(electricity_single) over w as prev_electricity_single,
    lag(electricity_day) over w as prev_electricity_day,
    lag(electricity_night) over w as prev_electricity_night,
    water - lag(water) over w as diff_water,
    gas - lag(gas) over w as diff_gas,
    electricity_single - lag(electricity_single) over w as diff_electricity_single,
    electricity_day - lag(electricity_day) over w as diff_electricity_day,
    electricity_night - lag(electricity_night) over w as diff_electricity_night
  from readings
  window w as (partition by property_id order by date)
`);
