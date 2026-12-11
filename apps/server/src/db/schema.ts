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

const money = (name: string) => numeric(name, { precision: 10, scale: 2, mode: 'number' });
const rate = (name: string) => numeric(name, { precision: 10, scale: 4, mode: 'number' });
const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).defaultNow();

export const properties = pgTable(
  'properties',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    user_id: uuid('user_id').notNull(),
    name: text('name').notNull(),
    electricity_type: text('electricity_type', { enum: ['single', 'double'] }).notNull(),
    created_at: createdAt(),
    updated_at: updatedAt(),
  },
  t => [
    check('properties_electricity_type_check', sql`${t.electricity_type} in ('single', 'double')`),
    index('idx_properties_user_id').on(t.user_id),
  ],
);

export const propertyMembers = pgTable(
  'property_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    property_id: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    user_id: uuid('user_id').notNull(),
    role: text('role', { enum: ['viewer', 'admin'] })
      .notNull()
      .default('viewer'),
    invited_email: text('invited_email'),
    created_at: createdAt().notNull(),
  },
  t => [
    unique('property_members_property_id_user_id_key').on(t.property_id, t.user_id),
    check('property_members_role_check', sql`${t.role} in ('viewer', 'admin')`),
    index('idx_property_members_property_id').on(t.property_id),
    index('idx_property_members_user_id').on(t.user_id),
  ],
);

export const readings = pgTable(
  'readings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    property_id: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    date: timestamp('date', { withTimezone: true }).notNull(),
    electricity_single: money('electricity_single'),
    electricity_day: money('electricity_day'),
    electricity_night: money('electricity_night'),
    water: money('water').default(0),
    gas: money('gas').default(0),
    electricity_baseline_single: numeric('electricity_baseline_single', { mode: 'number' }),
    electricity_baseline_day: numeric('electricity_baseline_day', { mode: 'number' }),
    electricity_baseline_night: numeric('electricity_baseline_night', { mode: 'number' }),
    electricity_old_final_single: numeric('electricity_old_final_single', { mode: 'number' }),
    electricity_old_final_day: numeric('electricity_old_final_day', { mode: 'number' }),
    electricity_old_final_night: numeric('electricity_old_final_night', { mode: 'number' }),
    water_baseline: numeric('water_baseline', { mode: 'number' }),
    water_old_final: numeric('water_old_final', { mode: 'number' }),
    gas_baseline: numeric('gas_baseline', { mode: 'number' }),
    gas_old_final: numeric('gas_old_final', { mode: 'number' }),
    created_at: createdAt(),
    updated_at: updatedAt(),
  },
  t => [index('idx_readings_property_id_date').on(t.property_id, t.date)],
);

export const tariffs = pgTable(
  'tariffs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    property_id: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    start_date: date('start_date').notNull(),
    end_date: date('end_date'),
    rate_electricity_single: rate('rate_electricity_single'),
    rate_electricity_day: rate('rate_electricity_day'),
    rate_electricity_night: rate('rate_electricity_night'),
    rate_water: rate('rate_water').default(0),
    rate_gas: rate('rate_gas').default(0),
    fixed_internet: money('fixed_internet').default(0),
    fixed_maintenance: money('fixed_maintenance').default(0),
    fixed_gas_delivery: money('fixed_gas_delivery').default(0),
    created_at: createdAt(),
    updated_at: updatedAt(),
  },
  t => [index('idx_tariffs_property_id_start_date').on(t.property_id, t.start_date)],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    property_id: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    user_id: uuid('user_id'),
    action: text('action').notNull(),
    entity_type: text('entity_type'),
    entity_id: text('entity_id'),
    details: jsonb('details').$type<Record<string, unknown>>().default({}),
    created_at: createdAt().notNull(),
  },
  t => [index('idx_audit_log_property_id_created_at').on(t.property_id, t.created_at.desc())],
);

export const readingsStats = pgView('view_readings_stats', {
  id: uuid('id').notNull(),
  property_id: uuid('property_id').notNull(),
  date: timestamp('date', { withTimezone: true }).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }),
  water: money('water'),
  gas: money('gas'),
  electricity_single: money('electricity_single'),
  electricity_day: money('electricity_day'),
  electricity_night: money('electricity_night'),
  prev_water: money('prev_water'),
  prev_gas: money('prev_gas'),
  prev_electricity_single: money('prev_electricity_single'),
  prev_electricity_day: money('prev_electricity_day'),
  prev_electricity_night: money('prev_electricity_night'),
  diff_water: money('diff_water'),
  diff_gas: money('diff_gas'),
  diff_electricity_single: money('diff_electricity_single'),
  diff_electricity_day: money('diff_electricity_day'),
  diff_electricity_night: money('diff_electricity_night'),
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
