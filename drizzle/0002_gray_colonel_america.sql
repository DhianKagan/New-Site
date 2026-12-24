ALTER TABLE "products" ADD COLUMN "is_visible" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_products_visible" ON "products" USING btree ("is_visible");