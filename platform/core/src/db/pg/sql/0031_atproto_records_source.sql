ALTER TABLE "at_records" ADD COLUMN "source" text DEFAULT 'local' NOT NULL;--> statement-breakpoint
ALTER TABLE "at_records" ADD CONSTRAINT "at_records_source_check" CHECK (source IN ('local', 'ingested'));--> statement-breakpoint
CREATE INDEX "at_records_post_idx" ON "at_records" USING btree ("post_id");
