CREATE TABLE "meters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"zones" smallint DEFAULT 1 NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meters_kind_check" CHECK ("meters"."kind" in ('electricity', 'water', 'hot_water', 'gas', 'heat', 'other')),
	CONSTRAINT "meters_unit_check" CHECK ("meters"."unit" in ('kwh', 'm3', 'gcal', 'unit')),
	CONSTRAINT "meters_zones_check" CHECK ("meters"."zones" in (1, 2))
);
--> statement-breakpoint
CREATE TABLE "reading_values" (
	"reading_id" uuid NOT NULL,
	"meter_id" uuid NOT NULL,
	"zone" text NOT NULL,
	"value" numeric NOT NULL,
	"old_meter_final" numeric,
	"new_meter_start" numeric,
	CONSTRAINT "reading_values_pkey" PRIMARY KEY("reading_id","meter_id","zone"),
	CONSTRAINT "reading_values_zone_check" CHECK ("reading_values"."zone" in ('total', 'day', 'night'))
);
--> statement-breakpoint
CREATE TABLE "service_discounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"value" numeric(10, 2) NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_discounts_kind_check" CHECK ("service_discounts"."kind" in ('percent', 'amount')),
	CONSTRAINT "service_discounts_value_check" CHECK ("service_discounts"."value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "service_price_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"price_id" uuid NOT NULL,
	"zone" text DEFAULT 'total' NOT NULL,
	"up_to" numeric,
	"rate" numeric(10, 4) NOT NULL,
	CONSTRAINT "service_price_rates_zone_check" CHECK ("service_price_rates"."zone" in ('total', 'day', 'night'))
);
--> statement-breakpoint
CREATE TABLE "service_prices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"valid_from" date NOT NULL,
	"fixed_amount" numeric(10, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_prices_service_id_valid_from_key" UNIQUE("service_id","valid_from")
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text,
	"billing" text NOT NULL,
	"meter_id" uuid,
	"unit_basis" text,
	"active_months" smallint[],
	"supplier_name" text,
	"account_number" text,
	"payment_url" text,
	"payer" text DEFAULT 'me' NOT NULL,
	"payer_share" numeric(5, 2) DEFAULT 100 NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "services_kind_check" CHECK ("services"."kind" in ('electricity', 'gas', 'gas_distribution', 'water_supply', 'water_drainage', 'hot_water', 'heating', 'garbage', 'maintenance', 'internet', 'intercom', 'custom')),
	CONSTRAINT "services_billing_check" CHECK ("services"."billing" in ('meter', 'fixed', 'per_unit')),
	CONSTRAINT "services_unit_basis_check" CHECK ("services"."unit_basis" is null or "services"."unit_basis" in ('residents', 'area_m2')),
	CONSTRAINT "services_payer_check" CHECK ("services"."payer" in ('me', 'tenant', 'owner')),
	CONSTRAINT "services_payer_share_check" CHECK ("services"."payer_share" >= 0 and "services"."payer_share" <= 100),
	CONSTRAINT "services_meter_check" CHECK ("services"."billing" <> 'meter' or "services"."meter_id" is not null),
	CONSTRAINT "services_per_unit_check" CHECK ("services"."billing" <> 'per_unit' or "services"."unit_basis" is not null),
	CONSTRAINT "services_custom_name_check" CHECK ("services"."kind" <> 'custom' or "services"."name" is not null)
);
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "residents" smallint;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "area_m2" numeric(8, 2);--> statement-breakpoint
ALTER TABLE "meters" ADD CONSTRAINT "meters_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_values" ADD CONSTRAINT "reading_values_reading_id_readings_id_fk" FOREIGN KEY ("reading_id") REFERENCES "public"."readings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_values" ADD CONSTRAINT "reading_values_meter_id_meters_id_fk" FOREIGN KEY ("meter_id") REFERENCES "public"."meters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_discounts" ADD CONSTRAINT "service_discounts_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_price_rates" ADD CONSTRAINT "service_price_rates_price_id_service_prices_id_fk" FOREIGN KEY ("price_id") REFERENCES "public"."service_prices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_prices" ADD CONSTRAINT "service_prices_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_meter_id_meters_id_fk" FOREIGN KEY ("meter_id") REFERENCES "public"."meters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_meters_property_id" ON "meters" USING btree ("property_id");--> statement-breakpoint
CREATE INDEX "idx_reading_values_meter_id" ON "reading_values" USING btree ("meter_id");--> statement-breakpoint
CREATE INDEX "idx_service_discounts_service_id" ON "service_discounts" USING btree ("service_id");--> statement-breakpoint
CREATE INDEX "idx_service_price_rates_price_id" ON "service_price_rates" USING btree ("price_id");--> statement-breakpoint
CREATE INDEX "idx_services_property_id" ON "services" USING btree ("property_id");--> statement-breakpoint
CREATE INDEX "idx_services_meter_id" ON "services" USING btree ("meter_id");