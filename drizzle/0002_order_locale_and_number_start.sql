ALTER TABLE "orders" ADD COLUMN "locale" text DEFAULT 'fi' NOT NULL;--> statement-breakpoint
-- Customer-facing order numbers start at 1001. Never moves the sequence backwards (existing numbers stay unique).
SELECT setval(pg_get_serial_sequence('orders', 'order_number'), GREATEST(1000, (SELECT COALESCE(MAX("order_number"), 0) FROM "orders")));
