ALTER TABLE "readings" ALTER COLUMN "water" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "readings" ALTER COLUMN "gas" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "tariffs" ALTER COLUMN "rate_water" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "tariffs" ALTER COLUMN "rate_gas" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "tariffs" ALTER COLUMN "fixed_internet" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "tariffs" ALTER COLUMN "fixed_maintenance" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "tariffs" ALTER COLUMN "fixed_gas_delivery" SET DEFAULT 0;