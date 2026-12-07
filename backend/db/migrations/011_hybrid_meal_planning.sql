-- Repeatable: extends the existing profile and scheduled-meal records in place.
BEGIN;

ALTER TABLE nutrition_profiles
    ADD COLUMN IF NOT EXISTS allergy_preferences TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE subscription_delivery_meals
    ADD COLUMN IF NOT EXISTS meal_name_snapshot VARCHAR(200),
    ADD COLUMN IF NOT EXISTS unit_price_snapshot NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS calories_snapshot NUMERIC(8,2),
    ADD COLUMN IF NOT EXISTS protein_g_snapshot NUMERIC(8,2),
    ADD COLUMN IF NOT EXISTS carbs_g_snapshot NUMERIC(8,2),
    ADD COLUMN IF NOT EXISTS fat_g_snapshot NUMERIC(8,2),
    ADD COLUMN IF NOT EXISTS customizations_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb;

COMMIT;
