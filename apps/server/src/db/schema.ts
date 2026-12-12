import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  jsonb,
  numeric,
  pgTable,
  pgView,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [index('idx_sessions_user_id').on(t.userId)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    index('idx_accounts_user_id').on(t.userId),
    unique('accounts_provider_id_account_id_key').on(t.providerId, t.accountId),
  ],
);

export const verifications = pgTable(
  'verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [index('idx_verifications_identifier').on(t.identifier)],
);

const money = (name: string) => numeric(name, { precision: 10, scale: 2, mode: 'number' });
const rate = (name: string) => numeric(name, { precision: 10, scale: 4, mode: 'number' });
const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).defaultNow();

export const properties = pgTable(
  'properties',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    electricity_type: text('electricity_type', { enum: ['single', 'double'] }).notNull(),
    /** For services billed per resident. */
    residents: smallint('residents'),
    /** For services billed per square metre. */
    area_m2: numeric('area_m2', { precision: 8, scale: 2, mode: 'number' }),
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
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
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

// --- Services model: meters → services → prices from a date. See calculations/service-cost.ts ---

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
export const SERVICE_PAYERS = ['me', 'tenant', 'owner'] as const;
export const DISCOUNT_KINDS = ['percent', 'amount'] as const;

const inList = (values: readonly string[]) => sql.raw(values.map(v => `'${v}'`).join(', '));

export const meters = pgTable(
  'meters',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    property_id: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: METER_KINDS }).notNull(),
    name: text('name').notNull(),
    unit: text('unit', { enum: METER_UNITS }).notNull(),
    /** 1 = one value, 2 = day and night. */
    zones: smallint('zones').notNull().default(1),
    sort_order: smallint('sort_order').notNull().default(0),
    archived_at: timestamp('archived_at', { withTimezone: true }),
    created_at: createdAt().notNull(),
  },
  t => [
    check('meters_kind_check', sql`${t.kind} in (${inList(METER_KINDS)})`),
    check('meters_unit_check', sql`${t.unit} in (${inList(METER_UNITS)})`),
    check('meters_zones_check', sql`${t.zones} in (1, 2)`),
    index('idx_meters_property_id').on(t.property_id),
  ],
);

/** One meter's value in one reading. Replacement works as on `readings`, per meter. */
export const readingValues = pgTable(
  'reading_values',
  {
    reading_id: uuid('reading_id')
      .notNull()
      .references(() => readings.id, { onDelete: 'cascade' }),
    meter_id: uuid('meter_id')
      .notNull()
      .references(() => meters.id, { onDelete: 'cascade' }),
    zone: text('zone', { enum: METER_ZONES }).notNull(),
    value: numeric('value', { mode: 'number' }).notNull(),
    /** Replacement: the old meter's last value. */
    old_meter_final: numeric('old_meter_final', { mode: 'number' }),
    /** Replacement: the new meter's starting value. */
    new_meter_start: numeric('new_meter_start', { mode: 'number' }),
  },
  t => [
    primaryKey({ name: 'reading_values_pkey', columns: [t.reading_id, t.meter_id, t.zone] }),
    check('reading_values_zone_check', sql`${t.zone} in (${inList(METER_ZONES)})`),
    index('idx_reading_values_meter_id').on(t.meter_id),
  ],
);

export const services = pgTable(
  'services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    property_id: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: SERVICE_KINDS }).notNull(),
    /** Own name; required for `custom`. */
    name: text('name'),
    billing: text('billing', { enum: SERVICE_BILLING }).notNull(),
    meter_id: uuid('meter_id').references(() => meters.id),
    unit_basis: text('unit_basis', { enum: SERVICE_UNIT_BASIS }),
    /** Months (1–12) the service is charged in; null = all year. */
    active_months: smallint('active_months').array(),
    supplier_name: text('supplier_name'),
    account_number: text('account_number'),
    payment_url: text('payment_url'),
    payer: text('payer', { enum: SERVICE_PAYERS }).notNull().default('me'),
    payer_share: numeric('payer_share', { precision: 5, scale: 2, mode: 'number' })
      .notNull()
      .default(100),
    sort_order: smallint('sort_order').notNull().default(0),
    archived_at: timestamp('archived_at', { withTimezone: true }),
    created_at: createdAt().notNull(),
  },
  t => [
    check('services_kind_check', sql`${t.kind} in (${inList(SERVICE_KINDS)})`),
    check('services_billing_check', sql`${t.billing} in (${inList(SERVICE_BILLING)})`),
    check(
      'services_unit_basis_check',
      sql`${t.unit_basis} is null or ${t.unit_basis} in (${inList(SERVICE_UNIT_BASIS)})`,
    ),
    check('services_payer_check', sql`${t.payer} in (${inList(SERVICE_PAYERS)})`),
    check('services_payer_share_check', sql`${t.payer_share} >= 0 and ${t.payer_share} <= 100`),
    check('services_meter_check', sql`${t.billing} <> 'meter' or ${t.meter_id} is not null`),
    check(
      'services_per_unit_check',
      sql`${t.billing} <> 'per_unit' or ${t.unit_basis} is not null`,
    ),
    check('services_custom_name_check', sql`${t.kind} <> 'custom' or ${t.name} is not null`),
    index('idx_services_property_id').on(t.property_id),
    index('idx_services_meter_id').on(t.meter_id),
  ],
);

/** A service's price from `valid_from` until the next price. */
export const servicePrices = pgTable(
  'service_prices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    service_id: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    valid_from: date('valid_from').notNull(),
    /** For `fixed` services: the amount per month. */
    fixed_amount: money('fixed_amount'),
    created_at: createdAt().notNull(),
  },
  t => [unique('service_prices_service_id_valid_from_key').on(t.service_id, t.valid_from)],
);

/** Rates of a price, per zone; several rows with `up_to` make tiers (null = the rest). */
export const servicePriceRates = pgTable(
  'service_price_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    price_id: uuid('price_id')
      .notNull()
      .references(() => servicePrices.id, { onDelete: 'cascade' }),
    zone: text('zone', { enum: METER_ZONES }).notNull().default('total'),
    up_to: numeric('up_to', { mode: 'number' }),
    rate: rate('rate').notNull(),
  },
  t => [
    check('service_price_rates_zone_check', sql`${t.zone} in (${inList(METER_ZONES)})`),
    index('idx_service_price_rates_price_id').on(t.price_id),
  ],
);

/** Benefits and subsidies: a percent or an amount off a service, between two dates. */
export const serviceDiscounts = pgTable(
  'service_discounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    service_id: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: DISCOUNT_KINDS }).notNull(),
    value: money('value').notNull(),
    valid_from: date('valid_from').notNull(),
    valid_to: date('valid_to'),
    note: text('note'),
    created_at: createdAt().notNull(),
  },
  t => [
    check('service_discounts_kind_check', sql`${t.kind} in (${inList(DISCOUNT_KINDS)})`),
    check('service_discounts_value_check', sql`${t.value} >= 0`),
    index('idx_service_discounts_service_id').on(t.service_id),
  ],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    property_id: uuid('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    user_id: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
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
