ALTER TABLE "at_records" ADD COLUMN "source" text DEFAULT 'local' NOT NULL;--> statement-breakpoint
CREATE INDEX "at_records_post_idx" ON "at_records" USING btree ("post_id");
