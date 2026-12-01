-- Lifecycle controls for customer subscriptions and their delivery cutoff times.
-- Repeatable: scripts/migrate.js applies every migration on each run.
BEGIN;

ALTER TABLE user_subscriptions
    ADD COLUMN IF NOT EXISTS paused_from DATE,
    ADD COLUMN IF NOT EXISTS resume_date DATE,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS cancel_reason TEXT;

ALTER TABLE subscription_deliveries
    ADD COLUMN IF NOT EXISTS cutoff_at TIMESTAMP;

ALTER TABLE user_subscriptions
    DROP CONSTRAINT IF EXISTS user_subscriptions_status_check;

ALTER TABLE user_subscriptions
    ADD CONSTRAINT user_subscriptions_status_check
    CHECK (status IN ('PENDING', 'ACTIVE', 'PAUSED', 'CANCELLED', 'COMPLETED')) NOT VALID;

COMMIT;
