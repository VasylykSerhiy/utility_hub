CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"user_id" uuid,
	"action" text NOT NULL,
	"entity_type" text,
	"entity_id" text,
	"details" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "properties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"electricity_type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "properties_electricity_type_check" CHECK ("properties"."electricity_type" in ('single', 'double'))
);
--> statement-breakpoint
CREATE TABLE "property_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text DEFAULT 'viewer' NOT NULL,
	"invited_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "property_members_property_id_user_id_key" UNIQUE("property_id","user_id"),
	CONSTRAINT "property_members_role_check" CHECK ("property_members"."role" in ('viewer', 'admin'))
);
--> statement-breakpoint
CREATE TABLE "readings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"date" timestamp with time zone NOT NULL,
	"electricity_single" numeric(10, 2),
	"electricity_day" numeric(10, 2),
	"electricity_night" numeric(10, 2),
	"water" numeric(10, 2) DEFAULT '0',
	"gas" numeric(10, 2) DEFAULT '0',
	"electricity_baseline_single" numeric,
	"electricity_baseline_day" numeric,
	"electricity_baseline_night" numeric,
	"electricity_old_final_single" numeric,
	"electricity_old_final_day" numeric,
	"electricity_old_final_night" numeric,
	"water_baseline" numeric,
	"water_old_final" numeric,
	"gas_baseline" numeric,
	"gas_old_final" numeric,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tariffs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"rate_electricity_single" numeric(10, 4),
	"rate_electricity_day" numeric(10, 4),
	"rate_electricity_night" numeric(10, 4),
	"rate_water" numeric(10, 4) DEFAULT '0',
	"rate_gas" numeric(10, 4) DEFAULT '0',
	"fixed_internet" numeric(10, 2) DEFAULT '0',
	"fixed_maintenance" numeric(10, 2) DEFAULT '0',
	"fixed_gas_delivery" numeric(10, 2) DEFAULT '0',
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_members" ADD CONSTRAINT "property_members_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "readings" ADD CONSTRAINT "readings_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tariffs" ADD CONSTRAINT "tariffs_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_audit_log_property_id_created_at" ON "audit_log" USING btree ("property_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_properties_user_id" ON "properties" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_property_members_property_id" ON "property_members" USING btree ("property_id");--> statement-breakpoint
CREATE INDEX "idx_property_members_user_id" ON "property_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_readings_property_id_date" ON "readings" USING btree ("property_id","date");--> statement-breakpoint
CREATE INDEX "idx_tariffs_property_id_start_date" ON "tariffs" USING btree ("property_id","start_date");--> statement-breakpoint
CREATE VIEW "public"."view_readings_stats" AS (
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
);