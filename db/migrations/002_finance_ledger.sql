BEGIN;

ALTER TABLE pedidos DROP CONSTRAINT IF EXISTS pedidos_payment_status_check;
ALTER TABLE pedidos ADD CONSTRAINT pedidos_payment_status_check
  CHECK (payment_status IN ('PENDING','PROCESSING','AUTHORIZED','PAID','REJECTED','EXPIRED','CANCELLED','FAILED','RECONCILIATION_REQUIRED')) NOT VALID;

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id INTEGER NOT NULL REFERENCES pedidos(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL DEFAULT 'APIBANCO' CHECK (provider = 'APIBANCO'),
  provider_session_id UUID UNIQUE,
  provider_transaction_id UUID UNIQUE,
  idempotency_key UUID UNIQUE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'MXN' CHECK (currency = 'MXN'),
  payment_method TEXT NOT NULL DEFAULT 'Banco KIKE',
  payment_status TEXT NOT NULL CHECK (payment_status IN ('PENDING','PROCESSING','AUTHORIZED','PAID','REJECTED','EXPIRED','CANCELLED','FAILED','RECONCILIATION_REQUIRED')),
  provider_reference TEXT,
  authorized_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS payments_one_paid_per_order
  ON payments(order_id) WHERE payment_status = 'PAID';
CREATE INDEX IF NOT EXISTS payments_status_created_idx
  ON payments(payment_status, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_order_created_idx
  ON payments(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_provider_transaction_idx
  ON payments(provider_transaction_id) WHERE provider_transaction_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_events (
  id BIGSERIAL PRIMARY KEY,
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_source TEXT NOT NULL CHECK (event_source IN ('checkout','apibanco','admin_reconciliation','migration')),
  provider_reference TEXT,
  event_payload JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(event_payload) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS payment_events_payment_created_idx
  ON payment_events(payment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  provider_refund_id TEXT UNIQUE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  refund_status TEXT NOT NULL CHECK (refund_status IN ('PENDING','PROCESSING','REFUNDED','REJECTED','FAILED')),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS payment_refunds_payment_created_idx
  ON payment_refunds(payment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_reconciliation (
  id BIGSERIAL PRIMARY KEY,
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  local_status TEXT NOT NULL,
  provider_status TEXT,
  discrepancy_type TEXT,
  reconciliation_status TEXT NOT NULL CHECK (reconciliation_status IN ('MATCHED','DISCREPANCY','ERROR','PENDING')),
  reconciliation_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolution_details JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(resolution_details) = 'object')
);
CREATE INDEX IF NOT EXISTS payment_reconciliation_status_date_idx
  ON payment_reconciliation(reconciliation_status, reconciliation_date DESC);
CREATE INDEX IF NOT EXISTS payment_reconciliation_payment_date_idx
  ON payment_reconciliation(payment_id, reconciliation_date DESC);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('SUPERADMIN','ADMIN','FINANZAS','OPERADOR','SYSTEM')),
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  result TEXT NOT NULL CHECK (result IN ('SUCCESS','DENIED','ERROR')),
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS admin_audit_logs_created_idx
  ON admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_logs_resource_idx
  ON admin_audit_logs(resource_type, resource_id, created_at DESC);

INSERT INTO payments (
  order_id, provider_session_id, provider_transaction_id, idempotency_key,
  amount_minor, currency, payment_method, payment_status, confirmed_at,
  created_at, updated_at
)
SELECT
  p.id, p.bank_session_id, p.bank_transaction_id, COALESCE(p.payment_idempotency_key, gen_random_uuid()),
  p.total_minor, 'MXN', COALESCE(p.payment_method, 'Banco KIKE'),
  CASE WHEN p.payment_status IN ('PENDING','PROCESSING','AUTHORIZED','PAID','REJECTED','EXPIRED','CANCELLED','FAILED')
    THEN p.payment_status ELSE 'PENDING' END,
  p.payment_confirmed_at, COALESCE(p.payment_created_at, p.fecha, NOW()), COALESCE(p.payment_updated_at, NOW())
FROM pedidos p
WHERE p.total_minor IS NOT NULL AND p.total_minor > 0
ON CONFLICT DO NOTHING;

INSERT INTO payment_events (payment_id, previous_status, new_status, event_type, event_source, provider_reference, event_payload)
SELECT p.id, NULL, p.payment_status, 'legacy_payment_imported', 'migration', p.provider_transaction_id::text,
       jsonb_build_object('providerSessionId', p.provider_session_id, 'amountMinor', p.amount_minor, 'currency', p.currency)
FROM payments p
WHERE NOT EXISTS (
  SELECT 1 FROM payment_events e WHERE e.payment_id = p.id AND e.event_source = 'migration' AND e.event_type = 'legacy_payment_imported'
)
ON CONFLICT DO NOTHING;

COMMIT;
