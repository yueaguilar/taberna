'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const bankApi = require('../services/bank-api');
const { isSameOrigin } = require('../services/request-origin');

test('Banco KIKE auth proxy uses the configured HTTPS API and server-side origin', async t => {
  process.env.NODE_ENV = 'test';
  process.env.PUBLIC_BASE_URL = 'https://taberna.example';
  process.env.BANK_API_BASE_URL = 'https://banco.example';
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });

  let captured;
  global.fetch = async (url, options) => {
    captured = { url: String(url), options };
    return new Response(JSON.stringify({ success: true, requiresVerification: true, phoneHint: '••••1234' }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };

  const result = await bankApi.request('/api/auth/login', {
    method: 'POST',
    body: { accountNumber: '1234567890', password: 'secret-test-password' }
  });

  assert.equal(captured.url, 'https://banco.example/api/auth/login');
  assert.equal(captured.options.headers.origin, 'https://taberna.example');
  assert.equal(captured.options.headers['content-type'], 'application/json');
  assert.equal(JSON.parse(captured.options.body).accountNumber, '1234567890');
  assert.equal(result.data.requiresVerification, true);
});

test('bank authentication POST requests are not retried after an ambiguous failure', async t => {
  process.env.NODE_ENV = 'test';
  process.env.PUBLIC_BASE_URL = 'https://taberna.example';
  process.env.BANK_API_BASE_URL = 'https://banco.example';
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });

  let calls = 0;
  global.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ message: 'temporary failure' }), {
      status: 503,
      headers: { 'content-type': 'application/json' }
    });
  };

  await assert.rejects(bankApi.request('/api/auth/login', {
    method: 'POST',
    body: { accountNumber: '1234567890', password: 'secret-test-password' }
  }));
  assert.equal(calls, 1);
});

test('bank auth origin validation supports HTTPS proxy and configured origins', () => {
  const previousPublicBaseUrl = process.env.PUBLIC_BASE_URL;
  const req = origin => ({
    protocol: 'https',
    get: name => ({ host: 'taberna-pzxn.onrender.com', origin })[name]
  });

  try {
    delete process.env.PUBLIC_BASE_URL;
    assert.equal(isSameOrigin(req('https://taberna-pzxn.onrender.com')), true);
    assert.equal(isSameOrigin(req('https://attacker.example')), false);

    process.env.PUBLIC_BASE_URL = 'https://taberna.example/';
    assert.equal(isSameOrigin(req('https://taberna.example')), true);
  } finally {
    if (previousPublicBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = previousPublicBaseUrl;
  }
});

test('bank API configuration requires HTTPS in production', () => {
  process.env.NODE_ENV = 'production';
  process.env.BANK_API_BASE_URL = 'http://banco.example';
  assert.throws(() => bankApi.configuration(), /bank_api_https_required/);
});
