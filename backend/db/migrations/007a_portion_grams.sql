-- Suffix avoids a filename collision with the parallel 007_promotions migration.
BEGIN;

ALTER TABLE cart_items
    ADD COLUMN IF NOT EXISTS extra_grams INTEGER NOT NULL DEFAULT 0;
ALTER TABLE order_items
    ADD COLUMN IF NOT EXISTS extra_grams INTEGER NOT NULL DEFAULT 0;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'cart_items_extra_grams_check'
          AND conrelid = 'cart_items'::regclass
    ) THEN
        ALTER TABLE cart_items ADD CONSTRAINT cart_items_extra_grams_check
            CHECK (extra_grams BETWEEN 0 AND 500 AND extra_grams % 50 = 0);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'order_items_extra_grams_check'
          AND conrelid = 'order_items'::regclass
    ) THEN
        ALTER TABLE order_items ADD CONSTRAINT order_items_extra_grams_check
            CHECK (extra_grams BETWEEN 0 AND 500 AND extra_grams % 50 = 0);
    END IF;
END $$;

COMMIT;
