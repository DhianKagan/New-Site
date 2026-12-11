CREATE INDEX "idx_analytics_events_created" ON "analytics_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_deals_stage_created" ON "deals" USING btree ("stage","created_at");--> statement-breakpoint
CREATE INDEX "idx_deals_customer_id" ON "deals" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "idx_products_cat_kit_stock" ON "products" USING btree ("cat","is_kit","in_stock");--> statement-breakpoint
CREATE INDEX "idx_products_brand" ON "products" USING btree ("brand");--> statement-breakpoint
CREATE INDEX "idx_tasks_status_due" ON "tasks" USING btree ("status","due_date");--> statement-breakpoint
CREATE INDEX "idx_tasks_deal_id" ON "tasks" USING btree ("deal_id");