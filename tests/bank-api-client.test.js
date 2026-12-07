'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const frontendSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'mains.js'), 'utf8');
const bankApiSource = frontendSource.match(/async function bankApi\(path, options = \{\}\) \{[\s\S]*?\n\}(?=\n\nfunction showBankAccount)/)?.[0];
assert.ok(bankApiSource, 'bankApi() must remain present in public/mains.js');

function createBankApi(fetchImplementation) {
  return vm.runInNewContext(`(${bankApiSource})`, { fetch: fetchImplementation, JSON });
}

test('bankApi serializes JSON bodies and preserves same-origin credentials and extra headers', async () => {
  let captured;
  const bankApi = createBankApi(async (url, options) => {
    captured = { url, options };
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  });

  const credentials = { accountNumber: '1234567890', password: 'pass [exact]' };
  const result = await bankApi('/auth/login', {
    method: 'POST',
    body: credentials,
    headers: { 'X-Request-Id': 'request-1' }
  });

  assert.equal(captured.url, '/api/bank/auth/login');
  assert.equal(captured.options.credentials, 'same-origin');
  assert.equal(captured.options.headers['Content-Type'], 'application/json');
  assert.equal(captured.options.headers['X-Request-Id'], 'request-1');
  assert.deepEqual(JSON.parse(captured.options.body), credentials);
  assert.notEqual(captured.options.body, '[object Object]');
  assert.equal(result.success, true);
});

test('bankApi omits absent bodies and reports JSON HTTP errors', async () => {
  let captured;
  const bankApi = createBankApi(async (_url, options) => {
    captured = options;
    return new Response(JSON.stringify({ success: false, message: 'Credenciales incorrectas.' }), { status: 401 });
  });

  await assert.rejects(bankApi('/auth/me'), /Credenciales incorrectas\./);
  assert.equal(captured.credentials, 'same-origin');
  assert.equal(Object.hasOwn(captured, 'body'), false);
  assert.equal(Object.hasOwn(captured.headers, 'Content-Type'), false);
});