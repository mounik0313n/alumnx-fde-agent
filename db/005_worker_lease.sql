-- A lease on outbox events: the worker claims an event for 2 minutes, so a QStash retry and a sweep
-- cannot process (and pay for) the same event at the same time.
ALTER TABLE raw.events ADD COLUMN IF NOT EXISTS locked_until timestamptz;

-- Dashboard time filters.
CREATE INDEX IF NOT EXISTS conv_created ON core.conversations (created_at);
CREATE INDEX IF NOT EXISTS feedback_time ON core.feedback (created_at);
CREATE INDEX IF NOT EXISTS sentiment_time ON core.sentiment (created_at);
