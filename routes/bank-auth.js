'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const bankApi = require('../services/bank-api');

const router = express.Router();
const mutationLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });

function readBankCookies(req) {
  const cookies = [];
  for (const name of ['banco_access', 'banco_refresh']) {
    const match = String(req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(`${name}=`));
    if (!match) continue;
    const separator = match.indexOf('=');
    cookies.push({ name, value: decodeURIComponent(match.slice(separator + 1)) });
  }
  return cookies;
}

function requireSameOrigin(req, res, next) {
  if (!req.get('origin')) return res.status(403).json({ success: false, message: 'Origen no autorizado.' });
  try {
    const expected = new URL(process.env.PUBLIC_BASE_URL || `http://${req.get('host')}`).origin;
    if (new URL(req.get('origin')).origin !== expected) return res.status(403).json({ success: false, message: 'Origen no autorizado.' });
  } catch { return res.status(403).json({ success: false, message: 'Origen no autorizado.' }); }
  return next();
}

function cookieOptions(maxAge) {
  const secure = process.env.NODE_ENV === 'production';
  return { httpOnly: true, secure, sameSite: secure ? 'None' : 'Lax', path: '/', ...(maxAge ? { maxAge } : {}) };
}

function setBankCookies(res, cookies) {
  for (const cookie of cookies) {
    const maxAge = cookie.name === 'banco_refresh' ? 7 * 24 * 60 * 60 * 1000 : 10 * 60 * 1000;
    res.cookie(cookie.name, cookie.value, cookieOptions(maxAge));
  }
}

router.use(rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }));

router.post('/auth/login', mutationLimiter, requireSameOrigin, async (req, res) => {
  const accountNumber = String(req.body?.accountNumber || '').trim();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!/^\d{10}$/.test(accountNumber) || !password || password.length > 256) {
    return res.status(400).json({ success: false, message: 'Ingresa un número de cuenta y una contraseña válidos.' });
  }
  try {
    const result = await bankApi.request('/api/auth/login', { method: 'POST', body: { accountNumber, password } });
    setBankCookies(res, result.cookies);
    res.json(result.data);
  } catch (error) {
    res.status(error.status || 503).json(error.data || { success: false, message: 'No fue posible conectar con Banco KIKE.' });
  }
});

router.post('/auth/login/verify', mutationLimiter, requireSameOrigin, async (req, res) => {
  const accountNumber = String(req.body?.accountNumber || '').trim();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const code = String(req.body?.code || '').trim();
  if (!/^\d{10}$/.test(accountNumber) || !password || password.length > 256 || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ success: false, message: 'Ingresa cuenta, contraseña y código SMS de 6 dígitos.' });
  }
  try {
    const result = await bankApi.request('/api/auth/login/verify', { method: 'POST', body: { accountNumber, password, code } });
    setBankCookies(res, result.cookies);
    res.json(result.data);
  } catch (error) {
    res.status(error.status || 503).json(error.data || { success: false, message: 'No fue posible verificar el inicio de sesión.' });
  }
});

router.post('/auth/logout', mutationLimiter, requireSameOrigin, async (req, res) => {
  try {
    const result = await bankApi.request('/api/auth/logout', { method: 'POST', bankCookies: readBankCookies(req) });
    for (const name of ['banco_access', 'banco_refresh']) res.clearCookie(name, cookieOptions());
    res.json(result.data);
  } catch (error) {
    res.status(error.status || 503).json(error.data || { success: false, message: 'No fue posible cerrar la sesión bancaria.' });
  }
});

router.get('/auth/me', async (req, res) => {
  try {
    const result = await bankApi.request('/api/auth/me', { bankCookies: readBankCookies(req) });
    setBankCookies(res, result.cookies);
    res.json(result.data);
  } catch (error) {
    res.status(error.status || 503).json(error.data || { success: false, message: 'No fue posible consultar la sesión bancaria.' });
  }
});

router.get('/movements', async (req, res) => {
  try {
    const result = await bankApi.request('/api/movimientos', { bankCookies: readBankCookies(req) });
    res.json(result.data);
  } catch (error) {
    res.status(error.status || 503).json(error.data || { success: false, message: 'No fue posible consultar los movimientos bancarios.' });
  }
});

module.exports = router;
