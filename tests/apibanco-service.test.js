'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const apibanco = require('../services/apibanco');

test('retries session creation with identical idempotency and server-only credentials', async t => {
  process.env.APIBANCO_API_KEY = 'sandbox-test-key-never-use-in-production';
  process.env.APIBANCO_BASE_URL = 'https://gateway.example';
  process.env.PUBLIC_BASE_URL = 'https://taberna.example';
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });

  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify(calls.length === 1 ? { error: 'temporarily_unavailable' } : {
      id: '9345f8a6-8a13-4e31-bb5c-81857f337f42', status: 'requires_customer_authorization'
    }), { status: calls.length === 1 ? 503 : 201, headers: { 'content-type': 'application/json' } });
  };

  const result = await apibanco.createCheckoutSession({
    orderId: 25,
    amountMinor: 4500,
    idempotencyKey: 'bb2a0a9c-438f-420f-a0de-bc0465e5ae0a'
  });

  assert.equal(result.status, 'requires_customer_authorization');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.headers['idempotency-key'], calls[1].options.headers['idempotency-key']);
  assert.equal(calls[0].options.headers.authorization, 'Bearer sandbox-test-key-never-use-in-production');
  assert.equal(JSON.stringify(result).includes('sandbox-test-key'), false);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    orderReference: 'taberna-25', amountMinor: 4500, currency: 'MXN', returnUrl: 'https://taberna.example/pago/retorno'
  });
});