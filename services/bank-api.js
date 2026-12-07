'use strict';

function configuration() {
  let baseUrl;
  try { baseUrl = new URL(process.env.BANK_API_BASE_URL || 'https://banco-vl95.onrender.com'); }
  catch { throw Object.assign(new Error('invalid_bank_api_url'), { status: 503 }); }
  if (baseUrl.protocol !== 'https:' && process.env.NODE_ENV === 'production') {
    throw Object.assign(new Error('bank_api_https_required'), { status: 503 });
  }
  return { baseUrl: baseUrl.origin, publicOrigin: new URL(process.env.PUBLIC_BASE_URL || 'http://localhost:3000').origin };
}

async function request(path, { method = 'GET', body, bankCookies = [], attempts = method === 'GET' ? 2 : 1 } = {}) {
  const { baseUrl, publicOrigin } = configuration();
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(new URL(path, baseUrl), {
        method,
        signal: controller.signal,
        headers: {
          accept: 'application/json',
          origin: publicOrigin,
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(bankCookies.length ? { cookie: bankCookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; ') } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      const data = await response.json().catch(() => ({}));
      const setCookies = typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : (response.headers.get('set-cookie') ? [response.headers.get('set-cookie')] : []);
      const parsedCookies = setCookies.map(header => {
        const pair = header.split(';')[0];
        const separator = pair.indexOf('=');
        return separator >= 0 ? { name: pair.slice(0, separator).trim(), value: pair.slice(separator + 1).trim() } : null;
      }).filter(cookie => cookie && ['banco_access', 'banco_refresh'].includes(cookie.name));
      if (!response.ok) {
        const error = Object.assign(new Error(data.message || 'bank_api_error'), { status: response.status, data });
        if ([502, 503, 504].includes(response.status) && attempt + 1 < attempts) { lastError = error; continue; }
        throw error;
      }
      return { data, cookies: parsedCookies };
    } catch (error) {
      if (error.name === 'AbortError') lastError = Object.assign(new Error('bank_timeout'), { status: 504 });
      else if (error.status) throw error;
      else lastError = Object.assign(new Error('bank_unavailable'), { status: 503 });
      if (attempt + 1 >= attempts) throw lastError;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError || Object.assign(new Error('bank_unavailable'), { status: 503 });
}

module.exports = { request, configuration };
