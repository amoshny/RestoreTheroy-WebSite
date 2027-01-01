-- Isolated staging database only. Never point at live CRM.
CREATE TABLE IF NOT EXISTS quote_outbox (
 request_id TEXT PRIMARY KEY NOT NULL,
 fingerprint TEXT NOT NULL,
 payload TEXT,
 received_at TEXT NOT NULL,
 ack_at TEXT,
 CHECK ((ack_at IS NULL AND payload IS NOT NULL) OR (ack_at IS NOT NULL AND payload IS NULL))
);
CREATE INDEX IF NOT EXISTS quote_outbox_pending ON quote_outbox(received_at,request_id) WHERE ack_at IS NULL;
