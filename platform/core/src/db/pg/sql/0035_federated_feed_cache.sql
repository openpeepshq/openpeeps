CREATE TABLE "federated_feed_cache" (
	"post_id" text PRIMARY KEY NOT NULL,
	"author_id" text NOT NULL,
	"author_handle" text,
	"community_domain" text,
	"display_name" text,
	"post_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"visibility" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "federated_feed_cache_created_at_idx" ON "federated_feed_cache" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "federated_feed_cache_visibility_idx" ON "federated_feed_cache" USING btree ("visibility");--> statement-breakpoint
CREATE INDEX "federated_feed_cache_community_idx" ON "federated_feed_cache" USING btree ("community_domain");--> statement-breakpoint
CREATE INDEX "federated_feed_cache_author_idx" ON "federated_feed_cache" USING btree ("author_id");
