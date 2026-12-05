'use strict';

const db = require('../database');

const TERMINAL_STATUSES = new Set(['PAID', 'REJECTED', 'EXPIRED', 'CANCELLED', 'FAILED']);
const PAYLOAD_KEYS = new Set(['status', 'transactionId', 'amountMinor', 'currency', 'orderReference', 'failureCode']);

function safePayload(payload = {}) {
  return Object.fromEntries(Object.entries(payload).filter(([key, value]) => PAYLOAD_KEYS.has(key) && (typeof value === 'string' || typeof value === 'number' || value === null)));
}

async function recordPaymentState({ orderId, sessionId, idempotencyKey, amountMinor, status, transactionId = null, eventSource = 'checkout', payload = {} }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const orderResult = await client.query('SELECT id,total_minor,bank_session_id,payment_status FROM pedidos WHERE id=$1 FOR UPDATE', [orderId]);
    if (!orderResult.rowCount) throw Object.assign(new Error('order_not_found'), { status: 404 });
    const order = orderResult.rows[0];
    if (Number(order.total_minor) !== Number(amountMinor) || order.bank_session_id !== sessionId) {
      throw Object.assign(new Error('payment_order_mismatch'), { status: 409 });
    }

    const paymentResult = await client.query('SELECT * FROM payments WHERE provider_session_id=$1 FOR UPDATE', [sessionId]);
    let payment = paymentResult.rows[0];
    if (!payment) {
      const created = await client.query(
        `INSERT INTO payments (order_id,provider,provider_session_id,idempotency_key,amount_minor,currency,payment_method,payment_status,provider_transaction_id,provider_reference,authorized_at,confirmed_at)
         VALUES ($1,'APIBANCO',$2,$3,$4,'MXN','Banco KIKE',$5,$6,$6,CASE WHEN $5='AUTHORIZED' THEN now() END,CASE WHEN $5='PAID' THEN now() END)
         ON CONFLICT (provider_session_id) DO UPDATE SET updated_at=payments.updated_at
         RETURNING *`,
        [orderId, sessionId, idempotencyKey, amountMinor, status, transactionId]
      );
      payment = created.rows[0];
      await client.query(
        `INSERT INTO payment_events (payment_id,previous_status,new_status,event_type,event_source,provider_reference,event_payload)
         VALUES ($1,NULL,$2,'payment_session_created',$3,$4,$5::jsonb)`,
        [payment.id, payment.payment_status, eventSource, transactionId, JSON.stringify(safePayload(payload))]
      );
    } else {
      if (Number(payment.amount_minor) !== Number(amountMinor) || payment.order_id !== orderId) {
        throw Object.assign(new Error('payment_immutable_fields_mismatch'), { status: 409 });
      }
      const previousStatus = payment.payment_status;
      const nextStatus = previousStatus === 'PAID' ? 'PAID' : status;
      if (previousStatus !== nextStatus || (transactionId && payment.provider_transaction_id !== transactionId)) {
        await client.query(
          `UPDATE payments SET payment_status=$1,provider_transaction_id=COALESCE(provider_transaction_id,$2),
             provider_reference=COALESCE(provider_reference,$2),authorized_at=CASE WHEN $1='AUTHORIZED' THEN COALESCE(authorized_at,now()) ELSE authorized_at END,
             confirmed_at=CASE WHEN $1='PAID' THEN COALESCE(confirmed_at,now()) ELSE confirmed_at END,updated_at=now()
           WHERE id=$3`,
          [nextStatus, transactionId, payment.id]
        );
        await client.query(
          `INSERT INTO payment_events (payment_id,previous_status,new_status,event_type,event_source,provider_reference,event_payload)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
          [payment.id, previousStatus, nextStatus, previousStatus === nextStatus ? 'provider_reference_attached' : 'status_changed', eventSource, transactionId, JSON.stringify(safePayload(payload))]
        );
        payment.payment_status = nextStatus;
      }
    }

    if (order.payment_status !== 'PAID' && !TERMINAL_STATUSES.has(order.payment_status)) {
      await client.query(
        `UPDATE pedidos SET payment_status=$1,bank_transaction_id=CASE WHEN $1='PAID' THEN COALESCE(bank_transaction_id,$2::uuid) ELSE bank_transaction_id END,
           payment_confirmed_at=CASE WHEN $1='PAID' THEN COALESCE(payment_confirmed_at,now()) ELSE payment_confirmed_at END,payment_updated_at=now()
         WHERE id=$3 AND payment_status IN ('PENDING','PROCESSING','AUTHORIZED')`,
        [payment.payment_status, transactionId, orderId]
      );
    }
    await client.query('COMMIT');
    return payment;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { recordPaymentState, safePayload, TERMINAL_STATUSES };
