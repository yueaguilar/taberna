'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const verifiedStatus = require('../services/payment-status');

function reconcileResult(result, orderReference, amountMinor) {
  const mismatches = [];
  if (Number(result.amountMinor) !== Number(amountMinor)) mismatches.push('amount_mismatch');
  if (result.currency !== 'MXN') mismatches.push('currency_mismatch');
  if (result.orderReference && result.orderReference !== orderReference) mismatches.push('order_reference_mismatch');
  if (result.status === 'paid') {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (typeof result.transactionId !== 'string' || !uuid.test(result.transactionId)) mismatches.push('invalid_transaction');
  }
  const normalized = verifiedStatus(result, amountMinor);
  return { status: mismatches.length ? 'RECONCILIATION_REQUIRED' : normalized, mismatches };
}

test('never converts a paid result with mismatched amount into PAID', () => {
  const result = reconcileResult({
    status: 'paid', transactionId: '9345f8a6-8a13-4e31-bb5c-81857f337f42',
    amountMinor: 4499, currency: 'MXN', orderReference: 'taberna-25'
  }, 'taberna-25', 4500);
  assert.deepEqual(result.mismatches, ['amount_mismatch']);
  assert.equal(result.status, 'RECONCILIATION_REQUIRED');
});

test('accepts a paid result only with transaction, amount, currency and reference', () => {
  const result = reconcileResult({
    status: 'paid', transactionId: '9345f8a6-8a13-4e31-bb5c-81857f337f42',
    amountMinor: 4500, currency: 'MXN', orderReference: 'taberna-25'
  }, 'taberna-25', 4500);
  assert.deepEqual(result.mismatches, []);
  assert.equal(result.status, 'PAID');
});

test('keeps pending, rejection and cancellation outcomes distinct', () => {
  assert.equal(reconcileResult({ status: 'requires_customer_authorization', amountMinor: 4500, currency: 'MXN' }, 'taberna-25', 4500).status, 'PENDING');
  assert.equal(reconcileResult({ status: 'rejected', amountMinor: 4500, currency: 'MXN' }, 'taberna-25', 4500).status, 'REJECTED');
  assert.equal(reconcileResult({ status: 'cancelled', amountMinor: 4500, currency: 'MXN' }, 'taberna-25', 4500).status, 'CANCELLED');
});
