BEGIN;

ALTER TABLE meal_swap_requests
    ADD COLUMN IF NOT EXISTS slot_number INTEGER
    CHECK (slot_number IS NULL OR slot_number > 0);

CREATE UNIQUE INDEX IF NOT EXISTS idx_meal_swap_requests_pending_slot
    ON meal_swap_requests (delivery_id, slot_number)
    WHERE status = 'PENDING' AND slot_number IS NOT NULL;

COMMIT;
