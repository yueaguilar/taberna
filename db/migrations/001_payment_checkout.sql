BEGIN;

ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS total_minor BIGINT;
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'PENDING';
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_method TEXT;
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_currency CHAR(3) NOT NULL DEFAULT 'MXN';
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS bank_session_id UUID;
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS bank_transaction_id UUID;
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_confirmed_at TIMESTAMPTZ;
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS checkout_token_hash BYTEA;
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_idempotency_key UUID;
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pedidos_payment_status_check') THEN
    ALTER TABLE pedidos ADD CONSTRAINT pedidos_payment_status_check
      CHECK (payment_status IN ('PENDING','PROCESSING','AUTHORIZED','PAID','REJECTED','EXPIRED','CANCELLED','FAILED')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pedidos_payment_currency_check') THEN
    ALTER TABLE pedidos ADD CONSTRAINT pedidos_payment_currency_check CHECK (payment_currency = 'MXN') NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pedidos_total_minor_check') THEN
    ALTER TABLE pedidos ADD CONSTRAINT pedidos_total_minor_check CHECK (total_minor IS NULL OR total_minor > 0) NOT VALID;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS pedidos_bank_session_id_unique
  ON pedidos(bank_session_id) WHERE bank_session_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS pedidos_bank_transaction_id_unique
  ON pedidos(bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS pedidos_payment_idempotency_key_unique
  ON pedidos(payment_idempotency_key) WHERE payment_idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS pedidos_payment_status_created_idx
  ON pedidos(payment_status, payment_created_at DESC);

COMMIT;