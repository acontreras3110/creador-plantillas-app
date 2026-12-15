ALTER TABLE "templates" ADD COLUMN "owner" text;--> statement-breakpoint
CREATE INDEX "templates_owner_idx" ON "templates" USING btree ("owner");