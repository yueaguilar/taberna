'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const adminAuth = require('../services/admin-auth');

test('issues a signed admin cookie and authenticates it without browser storage', () => {
  process.env.ADMIN_SESSION_SECRET = 'test-session-secret-with-more-than-32-bytes';
  let cookie;
  let options;
  const res = { cookie(name, value, cookieOptions) { cookie = `${name}=${value}`; options = cookieOptions; } };
  adminAuth.issueSession(res);
  const req = { headers: { cookie } };
  assert.equal(adminAuth.isAuthenticated(req), true);
  assert.equal(options.httpOnly, true);
  assert.equal(options.sameSite, 'Strict');
  assert.equal(options.path, '/');
  assert.equal(adminAuth.isAuthenticated({ headers: { cookie: `${cookie}x` } }), false);
});

test('rejects admin mutations from another origin', () => {
  process.env.PUBLIC_BASE_URL = 'https://taberna.example';
  process.env.ADMIN_SESSION_SECRET = 'test-session-secret-with-more-than-32-bytes';
  let cookie;
  adminAuth.issueSession({ cookie: (name, value) => { cookie = `${name}=${value}`; } });
  let responseStatus = 0;
  const res = { status(code) { responseStatus = code; return this; }, json() { return this; } };
  let calledNext = false;
  adminAuth.requireAdmin({ method: 'PATCH', headers: { cookie }, get: name => name === 'origin' ? 'https://attacker.example' : undefined }, res, () => { calledNext = true; });
  assert.equal(responseStatus, 403);
  assert.equal(calledNext, false);
});

test('maps role tokens to signed identities and rejects missing role credentials', () => {
  process.env.ADMIN_ACCESS_TOKEN = 'superadmin-token-with-at-least-32-characters';
  process.env.ADMIN_FINANCE_TOKEN = 'finance-token-with-at-least-32-characters';
  process.env.ADMIN_FINANCE_ID = 'finance-user-17';
  const financeIdentity = adminAuth.verifyAdminToken(process.env.ADMIN_FINANCE_TOKEN);
  assert.deepEqual(financeIdentity, { role: 'FINANZAS', actorId: 'finance-user-17' });
  assert.equal(adminAuth.verifyAdminToken('unknown-token'), null);
});

test('denies financial actions to an OPERADOR role in the backend middleware', () => {
  process.env.ADMIN_SESSION_SECRET = 'test-session-secret-with-more-than-32-bytes';
  process.env.PUBLIC_BASE_URL = 'https://taberna.example';
  let cookie;
  adminAuth.issueSession({ cookie: (name, value) => { cookie = `${name}=${value}`; } }, { role: 'OPERADOR', actorId: 'operator-8' });
  let status = 200;
  const res = { status(code) { status = code; return this; }, json() { return this; } };
  let continued = false;
  const req = { method: 'POST', headers: { cookie }, get: name => name === 'origin' ? 'https://taberna.example' : undefined, protocol: 'https' };
  adminAuth.requireAdmin(req, res, () => adminAuth.authorizeRoles('SUPERADMIN','ADMIN','FINANZAS')(req, res, () => { continued = true; }));
  assert.equal(status, 403);
  assert.equal(continued, false);
});