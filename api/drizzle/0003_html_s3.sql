ALTER TABLE "templates" ALTER COLUMN "html" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "templates" ADD COLUMN "html_key" text;--> statement-breakpoint
ALTER TABLE "templates" ADD COLUMN "data_mapping" jsonb;