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