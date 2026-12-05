'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const verifiedPaymentStatus = require('../services/payment-status');

const verifiedPayment = {
  status: 'paid',
  transactionId: '4c4a60e8-ea20-4d98-9b26-184a3f07a2a3',
  amountMinor: 12500,
  currency: 'MXN'
};

test('confirms a paid session only when transaction, amount and currency match', () => {
  assert.equal(verifiedPaymentStatus(verifiedPayment, 12500), 'PAID');
  assert.equal(verifiedPaymentStatus({ ...verifiedPayment, amountMinor: 12499 }, 12500), 'PROCESSING');
  assert.equal(verifiedPaymentStatus({ ...verifiedPayment, currency: 'USD' }, 12500), 'PROCESSING');
  assert.equal(verifiedPaymentStatus({ ...verifiedPayment, transactionId: null }, 12500), 'PROCESSING');
});

test('keeps non-success bank results separate from payment confirmation', () => {
  assert.equal(verifiedPaymentStatus({ status: 'rejected' }, 12500), 'REJECTED');
  assert.equal(verifiedPaymentStatus({ status: 'expired' }, 12500), 'EXPIRED');
  assert.equal(verifiedPaymentStatus({ status: 'cancelled' }, 12500), 'CANCELLED');
  assert.equal(verifiedPaymentStatus({ status: 'authorized' }, 12500), 'AUTHORIZED');
  assert.equal(verifiedPaymentStatus({ status: 'requires_customer_authorization' }, 12500), 'PENDING');
  assert.equal(verifiedPaymentStatus({ status: 'unknown' }, 12500), 'PROCESSING');
});