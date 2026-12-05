'use strict';

const crypto = require('node:crypto');

const COOKIE_NAME = 'taberna_admin';
const SESSION_TTL_SECONDS = 8 * 60 * 60;

function safeEqual(left, right) {
  const leftDigest = crypto.createHash('sha256').update(String(left || '')).digest();
  const rightDigest = crypto.createHash('sha256').update(String(right || '')).digest();
  return crypto.timingSafeEqual(leftDigest, rightDigest);
}

function sessionSecret() {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) throw Object.assign(new Error('admin_auth_not_configured'), { status: 503 });
  return secret;
}

function sign(expiry) {
  return crypto.createHmac('sha256', sessionSecret()).update(String(expiry)).digest('base64url');
}

function cookieOptions(maxAge) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'Strict',
    path: '/',
    maxAge
  };
}

function isSameOrigin(req) {
  const origin = req.get('origin');
  if (!origin) return false;
  try {
    const expected = process.env.PUBLIC_BASE_URL
      ? new URL(process.env.PUBLIC_BASE_URL).origin
      : `${req.protocol}://${req.get('host')}`;
    return new URL(origin).origin === expected;
  } catch { return false; }
}

function issueSession(res) {
  const expiry = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  res.cookie(COOKIE_NAME, `${expiry}.${sign(expiry)}`, cookieOptions(SESSION_TTL_SECONDS * 1000));
}

function clearSession(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions(0));
}

function isAuthenticated(req) {
  const rawCookie = (req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(`${COOKIE_NAME}=`));
  if (!rawCookie) return false;
  let value;
  try { value = decodeURIComponent(rawCookie.slice(COOKIE_NAME.length + 1)); }
  catch { return false; }
  const [expiry, signature, extra] = value.split('.');
  if (extra || !/^\d{10}$/.test(expiry) || !/^[A-Za-z0-9_-]{43}$/.test(signature) || Number(expiry) <= Math.floor(Date.now() / 1000)) return false;
  try { return safeEqual(sign(expiry), signature); }
  catch { return false; }
}

function requireAdmin(req, res, next) {
  if (!isAuthenticated(req)) return res.status(401).json({ error: 'Se requiere una sesión administrativa.' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isSameOrigin(req)) {
    return res.status(403).json({ error: 'Origen no autorizado.' });
  }
  return next();
}

function verifyAdminToken(provided) {
  const expected = process.env.ADMIN_ACCESS_TOKEN;
  if (!expected || Buffer.byteLength(expected, 'utf8') < 32) throw Object.assign(new Error('admin_auth_not_configured'), { status: 503 });
  return safeEqual(provided, expected);
}

module.exports = { clearSession, isAuthenticated, issueSession, isSameOrigin, requireAdmin, verifyAdminToken };