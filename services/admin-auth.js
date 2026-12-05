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

function sign(expiry, role, actorId) {
  return crypto.createHmac('sha256', sessionSecret()).update(`${expiry}.${role}.${actorId}`).digest('base64url');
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

function issueSession(res, identity = { role: 'SUPERADMIN', actorId: 'superadmin' }) {
  const expiry = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const encodedActor = Buffer.from(identity.actorId).toString('base64url');
  res.cookie(COOKIE_NAME, `${expiry}.${identity.role}.${encodedActor}.${sign(expiry, identity.role, encodedActor)}`, cookieOptions(SESSION_TTL_SECONDS * 1000));
}

function clearSession(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions(0));
}

function readIdentity(req) {
  const rawCookie = (req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(`${COOKIE_NAME}=`));
  if (!rawCookie) return null;
  let value;
  try { value = decodeURIComponent(rawCookie.slice(COOKIE_NAME.length + 1)); }
  catch { return null; }
  const [expiry, role, encodedActor, signature, extra] = value.split('.');
  const allowedRoles = new Set(['SUPERADMIN', 'ADMIN', 'FINANZAS', 'OPERADOR']);
  if (extra || !/^\d{10}$/.test(expiry) || !allowedRoles.has(role) || !/^[A-Za-z0-9_-]{1,128}$/.test(encodedActor) || !/^[A-Za-z0-9_-]{43}$/.test(signature) || Number(expiry) <= Math.floor(Date.now() / 1000)) return null;
  try {
    if (!safeEqual(sign(expiry, role, encodedActor), signature)) return null;
    return { role, actorId: Buffer.from(encodedActor, 'base64url').toString('utf8') };
  } catch { return null; }
}

function isAuthenticated(req) {
  return Boolean(readIdentity(req));
}

function getIdentity(req) {
  return readIdentity(req);
}

function requireAdmin(req, res, next) {
  const identity = readIdentity(req);
  if (!identity) return res.status(401).json({ error: 'Se requiere una sesión administrativa.' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isSameOrigin(req)) {
    return res.status(403).json({ error: 'Origen no autorizado.' });
  }
  req.admin = identity;
  return next();
}

function verifyAdminToken(provided) {
  const credentials = [
    ['SUPERADMIN', process.env.ADMIN_ACCESS_TOKEN, process.env.ADMIN_SUPERADMIN_ID],
    ['ADMIN', process.env.ADMIN_ADMIN_TOKEN, process.env.ADMIN_ADMIN_ID],
    ['FINANZAS', process.env.ADMIN_FINANCE_TOKEN, process.env.ADMIN_FINANCE_ID],
    ['OPERADOR', process.env.ADMIN_OPERATOR_TOKEN, process.env.ADMIN_OPERATOR_ID]
  ].filter(([, token]) => token && Buffer.byteLength(token, 'utf8') >= 32);
  if (!credentials.length) throw Object.assign(new Error('admin_auth_not_configured'), { status: 503 });
  let matched = null;
  for (const [role, token, actorId] of credentials) {
    if (safeEqual(provided, token)) matched = { role, actorId: actorId || role.toLowerCase() };
  }
  return matched;
}

function authorizeRoles(...roles) {
  return function roleAuthorization(req, res, next) {
    if (!req.admin || !roles.includes(req.admin.role)) {
      return res.status(403).json({ error: 'No tienes permiso para esta operación.' });
    }
    return next();
  };
}

module.exports = { authorizeRoles, clearSession, getIdentity, isAuthenticated, issueSession, isSameOrigin, requireAdmin, verifyAdminToken };