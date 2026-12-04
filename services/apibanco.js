'use strict';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function configuration() {
  const apiKey = process.env.APIBANCO_API_KEY;
  let baseUrl;
  try { baseUrl = new URL(process.env.APIBANCO_BASE_URL || 'https://apibanco-4ytc.onrender.com'); }
  catch { throw Object.assign(new Error('invalid_gateway_url'), { status: 503 }); }
  if (!apiKey || baseUrl.protocol !== 'https:' || !process.env.PUBLIC_BASE_URL) {
    throw Object.assign(new Error('payment_not_configured'), { status: 503 });
  }
  let returnUrl;
  try { returnUrl = new URL('/pago/retorno', process.env.PUBLIC_BASE_URL); }
  catch { throw Object.assign(new Error('invalid_public_base_url'), { status: 503 }); }
  if (returnUrl.protocol !== 'https:') throw Object.assign(new Error('public_https_required'), { status: 503 });
  return { apiKey, baseUrl: baseUrl.origin, returnUrl: returnUrl.toString() };
}

async function request(path, { method = 'GET', body, idempotencyKey, attempts = 2 } = {}) {
  const config = configuration();
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(new URL(path, config.baseUrl), {
        method,
        signal: controller.signal,
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${config.apiKey}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = Object.assign(new Error('gateway_error'), { status: response.status });
        if ([502, 503, 504].includes(response.status) && attempt + 1 < attempts) {
          lastError = error;
          continue;
        }
        throw error;
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') lastError = Object.assign(new Error('gateway_timeout'), { status: 504 });
      else if (error.status) throw error;
      else lastError = Object.assign(new Error('gateway_unavailable'), { status: 503 });
      if (attempt + 1 >= attempts) throw lastError;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError || Object.assign(new Error('gateway_unavailable'), { status: 503 });
}

async function createCheckoutSession({ orderId, amountMinor, idempotencyKey }) {
  if (!UUID_PATTERN.test(idempotencyKey)) throw Object.assign(new Error('invalid_idempotency_key'), { status: 500 });
  const config = configuration();
  return request('/v1/checkout/sessions', {
    method: 'POST',
    idempotencyKey,
    body: {
      orderReference: `taberna-${orderId}`,
      amountMinor,
      currency: 'MXN',
      returnUrl: config.returnUrl
    }
  });
}

async function getCheckoutSession(sessionId) {
  if (!UUID_PATTERN.test(sessionId)) throw Object.assign(new Error('invalid_checkout_session_id'), { status: 500 });
  return request(`/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
}

async function cancelCheckoutSession(sessionId) {
  if (!UUID_PATTERN.test(sessionId)) throw Object.assign(new Error('invalid_checkout_session_id'), { status: 500 });
  return request(`/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
}

module.exports = { createCheckoutSession, getCheckoutSession, cancelCheckoutSession, request };