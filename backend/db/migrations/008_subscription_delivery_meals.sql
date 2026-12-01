BEGIN;

CREATE TABLE IF NOT EXISTS subscription_delivery_meals (
    id BIGSERIAL PRIMARY KEY,
    delivery_id BIGINT NOT NULL REFERENCES subscription_deliveries(id) ON DELETE CASCADE,
    slot_number INTEGER NOT NULL CHECK (slot_number > 0),
    meal_id BIGINT NOT NULL REFERENCES meals(id) ON DELETE RESTRICT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (delivery_id, slot_number)
);

CREATE INDEX IF NOT EXISTS idx_subscription_delivery_meals_meal
    ON subscription_delivery_meals (meal_id);

COMMIT;
