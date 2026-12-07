'use strict';

function isSameOrigin(req) {
  const origin = req.get('origin');
  if (!origin) return false;
  const expectedOrigins = new Set([`${req.protocol}://${req.get('host')}`]);
  try {
    if (process.env.PUBLIC_BASE_URL) expectedOrigins.add(new URL(process.env.PUBLIC_BASE_URL).origin);
    return expectedOrigins.has(new URL(origin).origin);
  } catch { return false; }
}

module.exports = { isSameOrigin };