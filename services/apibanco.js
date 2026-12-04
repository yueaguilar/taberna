"use strict";

const DEFAULT_BASE_URL = "https://apibanco-4ytc.onrender.com";
const TIMEOUT_MS = 8000;

class ApiBancoError extends Error {
  constructor(message, { status = 502, code = "UPSTREAM_ERROR", details = null } = {}) {
    super(message);
    this.name = "ApiBancoError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function getBaseUrl() {
  const configured = process.env.APIBANCO_BASE_URL || DEFAULT_BASE_URL;
  let url;
  try { url = new URL(configured); } catch { throw new ApiBancoError("La URL de APIBANCO no es válida.", { status: 500, code: "CONFIG_ERROR" }); }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new ApiBancoError("APIBANCO_BASE_URL debe ser una URL HTTPS segura.", { status: 500, code: "CONFIG_ERROR" });
  }
  return url.origin;
}

async function request(path, { method = "GET", body, cookie, bearer, timeoutMs = TIMEOUT_MS } = {}) {
  const baseUrl = getBaseUrl();
  const headers = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      redirect: "manual"
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = { message: "Respuesta no JSON recibida de APIBANCO." }; }
    }
    return {
      status: response.status,
      data,
      durationMs: Date.now() - started,
      setCookie: typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [response.headers.get("set-cookie")].filter(Boolean)
    };
  } catch (error) {
    if (error.name === "AbortError") throw new ApiBancoError("APIBANCO tardó demasiado en responder.", { status: 504, code: "TIMEOUT" });
    throw new ApiBancoError("No fue posible establecer conexión segura con APIBANCO.", { status: 502, code: "CONNECTION_ERROR" });
  } finally {
    clearTimeout(timer);
  }
}

function sessionCookie(setCookies) {
  const cookie = setCookies.map(value => value.split(";")[0]).find(value => /^bk_session=/.test(value));
  if (!cookie) throw new ApiBancoError("APIBANCO no entregó la cookie de sesión esperada.", { status: 502, code: "SESSION_ERROR" });
  return cookie;
}

module.exports = { ApiBancoError, request, sessionCookie, getBaseUrl };
