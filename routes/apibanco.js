"use strict";

const crypto = require("crypto");
const express = require("express");
const { ApiBancoError, request, sessionCookie } = require("../services/apibanco");

const router = express.Router();
const sessions = new Map();
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const COOKIE_NAME = "taberna_apibanco_session";

function safeErrorMessage(status) {
  return ({
    400: "La solicitud no cumple el formato esperado.",
    401: "La sesión no es válida o expiró. Inicia sesión de nuevo.",
    403: "Tu cuenta no tiene permiso para realizar esta operación.",
    404: "No se encontró el recurso solicitado.",
    409: "La operación entra en conflicto con un registro existente.",
    422: "Uno o más campos no superan la validación.",
    429: "Se alcanzó el límite de solicitudes. Intenta más tarde.",
    500: "APIBANCO informó un error interno.",
    502: "APIBANCO no pudo procesar la solicitud.",
    503: "APIBANCO no está disponible temporalmente.",
    504: "APIBANCO tardó demasiado en responder."
  })[status] || "Ocurrió un error al comunicarse con APIBANCO.";
}

function publicData(value) {
  if (Array.isArray(value)) return value.map(publicData);
  if (!value || typeof value !== "object") return value;
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (/password|secret|token|api.?key|authorization|cookie/i.test(key)) continue;
    output[key] = publicData(item);
  }
  return output;
}

function sendResult(res, result) {
  if (result.status >= 400) {
    return res.status(result.status).json({
      error: safeErrorMessage(result.status),
      code: result.status === 401 ? "AUTH_REQUIRED" : result.status === 403 ? "FORBIDDEN" : `APIBANCO_${result.status}`,
      details: publicData(result.data),
      durationMs: result.durationMs
    });
  }
  if (result.status === 204) return res.sendStatus(204);
  return res.status(result.status).json({ data: publicData(result.data), durationMs: result.durationMs });
}

function handleError(res, error) {
  if (error instanceof ApiBancoError) {
    return res.status(error.status).json({ error: error.message, code: error.code });
  }
  return res.status(500).json({ error: "Error interno al preparar la solicitud.", code: "INTERNAL_ERROR" });
}

function requireSession(req, res, next) {
  const rawCookie = req.headers.cookie || "";
  const id = rawCookie.split(";").map(part => part.trim()).find(part => part.startsWith(`${COOKIE_NAME}=`))?.slice(COOKIE_NAME.length + 1);
  const entry = id && sessions.get(id);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (id) sessions.delete(id);
    res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/" });
    return res.status(401).json({ error: "Inicia sesión con una cuenta de APIBANCO para continuar.", code: "AUTH_REQUIRED" });
  }
  entry.expiresAt = Date.now() + SESSION_TTL_MS;
  req.apibancoCookie = entry.cookie;
  next();
}

function validUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function sessionRequest(req, path, options = {}) {
  return request(path, { ...options, cookie: req.apibancoCookie });
}

router.get("/health", async (_req, res) => {
  try {
    const result = await request("/health/live");
    return res.status(result.status).json({ ...result, data: publicData(result.data) });
  } catch (error) { return handleError(res, error); }
});

router.post("/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== "string" || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email) || typeof password !== "string" || password.length < 1 || password.length > 128) {
    return res.status(400).json({ error: "Ingresa un correo y contraseña válidos.", code: "INVALID_INPUT" });
  }
  try {
    const result = await request("/v1/auth/login", { method: "POST", body: { email, password } });
    if (result.status >= 400) return sendResult(res, result);
    const cookie = sessionCookie(result.setCookie);
    const id = crypto.randomBytes(32).toString("base64url");
    sessions.set(id, { cookie, expiresAt: Date.now() + SESSION_TTL_MS });
    res.cookie(COOKIE_NAME, id, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", maxAge: SESSION_TTL_MS, path: "/" });
    return res.status(result.status).json({ data: publicData(result.data), durationMs: result.durationMs });
  } catch (error) { return handleError(res, error); }
});

router.post("/logout", requireSession, (req, res) => {
  const id = req.cookies[COOKIE_NAME];
  sessions.delete(id);
  res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/" });
  return res.sendStatus(204);
});

router.post("/ping", requireSession, async (_req, res) => {
  const apiKey = process.env.APIBANCO_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "Configura una API key de sandbox nueva en el entorno del servidor.", code: "MISSING_API_KEY" });
  try { return sendResult(res, await request("/v1/integrations/ping", { method: "POST", bearer: apiKey })); }
  catch (error) { return handleError(res, error); }
});

router.post("/organizations", async (req, res) => {
  const { organizationName, fullName, email, password } = req.body || {};
  if (typeof organizationName !== "string" || organizationName.trim().length < 2 || organizationName.length > 160 ||
      (fullName !== undefined && (typeof fullName !== "string" || fullName.length > 120)) ||
      typeof email !== "string" || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email) ||
      typeof password !== "string" || password.length < 12 || password.length > 128) {
    return res.status(400).json({ error: "Revisa el nombre de organización, correo y contraseña (12 a 128 caracteres).", code: "INVALID_INPUT" });
  }
  try {
    const result = await request("/v1/organizations", { method: "POST", body: { organizationName: organizationName.trim(), ...(fullName === undefined ? {} : { fullName }), email, password } });
    return sendResult(res, result);
  } catch (error) { return handleError(res, error); }
});

router.get("/me", requireSession, async (req, res) => {
  try { return sendResult(res, await sessionRequest(req, "/v1/me")); }
  catch (error) { return handleError(res, error); }
});

router.get("/usage/summary", requireSession, async (req, res) => {
  try { return sendResult(res, await sessionRequest(req, "/v1/usage/summary")); }
  catch (error) { return handleError(res, error); }
});

router.get("/applications", requireSession, async (req, res) => {
  try { return sendResult(res, await sessionRequest(req, "/v1/applications")); }
  catch (error) { return handleError(res, error); }
});

router.post("/applications", requireSession, async (req, res) => {
  const { name, environment } = req.body || {};
  if (typeof name !== "string" || name.trim().length < 2 || name.length > 120 || (environment !== undefined && environment !== "sandbox")) {
    return res.status(400).json({ error: "El nombre debe tener entre 2 y 120 caracteres; el entorno solo puede ser sandbox.", code: "INVALID_INPUT" });
  }
  try { return sendResult(res, await sessionRequest(req, "/v1/applications", { method: "POST", body: { name: name.trim(), environment: "sandbox" } })); }
  catch (error) { return handleError(res, error); }
});

router.get("/applications/:id/keys", requireSession, async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: "El identificador de aplicación no es válido.", code: "INVALID_INPUT" });
  try { return sendResult(res, await sessionRequest(req, `/v1/applications/${req.params.id}/keys`)); }
  catch (error) { return handleError(res, error); }
});

router.post("/applications/:id/keys", requireSession, async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: "El identificador de aplicación no es válido.", code: "INVALID_INPUT" });
  const body = req.body || {};
  if (Object.keys(body).some(key => key !== "expiresAt") || (body.expiresAt !== undefined && (typeof body.expiresAt !== "string" || Number.isNaN(Date.parse(body.expiresAt))))) {
    return res.status(400).json({ error: "La única opción admitida es expiresAt con fecha ISO válida.", code: "INVALID_INPUT" });
  }
  try { return sendResult(res, await sessionRequest(req, `/v1/applications/${req.params.id}/keys`, { method: "POST", ...(body.expiresAt ? { body: { expiresAt: body.expiresAt } } : {}) })); }
  catch (error) { return handleError(res, error); }
});

router.delete("/applications/:applicationId/keys/:keyId", requireSession, async (req, res) => {
  if (!validUuid(req.params.applicationId) || !validUuid(req.params.keyId)) return res.status(400).json({ error: "Los identificadores no son válidos.", code: "INVALID_INPUT" });
  try { return sendResult(res, await sessionRequest(req, `/v1/applications/${req.params.applicationId}/keys/${req.params.keyId}`, { method: "DELETE" })); }
  catch (error) { return handleError(res, error); }
});

// Endpoints administrativos: APIBANCO valida el rol platform_admin en cada solicitud.
router.get("/admin/organizations", requireSession, async (req, res) => {
  try { return sendResult(res, await sessionRequest(req, "/v1/admin/organizations")); }
  catch (error) { return handleError(res, error); }
});

router.get("/admin/users", requireSession, async (req, res) => {
  const allowed = new Set(["page", "pageSize", "search", "organizationId", "role", "active"]);
  if (Object.keys(req.query).some(key => !allowed.has(key))) return res.status(400).json({ error: "Parámetros de búsqueda no reconocidos.", code: "INVALID_INPUT" });
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query)) {
    if (Array.isArray(value) || typeof value !== "string") return res.status(400).json({ error: "Parámetro de búsqueda inválido.", code: "INVALID_INPUT" });
    if (["page", "pageSize"].includes(key) && (!/^\d+$/.test(value) || Number(value) < 1 || (key === "pageSize" && Number(value) > 100))) return res.status(400).json({ error: "La página debe ser positiva y pageSize no puede superar 100.", code: "INVALID_INPUT" });
    if (key === "organizationId" && !validUuid(value)) return res.status(400).json({ error: "organizationId debe ser un UUID válido.", code: "INVALID_INPUT" });
    if (key === "active" && !["true", "false"].includes(value)) return res.status(400).json({ error: "active debe ser true o false.", code: "INVALID_INPUT" });
    if (key === "role" && !["org_owner", "org_admin", "org_member", "platform_admin"].includes(value)) return res.status(400).json({ error: "El rol solicitado no es válido.", code: "INVALID_INPUT" });
    query.set(key, value.slice(0, key === "search" ? 100 : 200));
  }
  try { return sendResult(res, await sessionRequest(req, `/v1/admin/users${query.size ? `?${query}` : ""}`)); }
  catch (error) { return handleError(res, error); }
});

router.get("/admin/users/:id", requireSession, async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: "El identificador de usuario no es válido.", code: "INVALID_INPUT" });
  try { return sendResult(res, await sessionRequest(req, `/v1/admin/users/${req.params.id}`)); }
  catch (error) { return handleError(res, error); }
});

router.patch("/admin/users/:id/role", requireSession, async (req, res) => {
  const { role, organizationId } = req.body || {};
  if (!validUuid(req.params.id) || !["org_owner", "org_admin", "org_member", "platform_admin"].includes(role) || (organizationId !== undefined && organizationId !== null && !validUuid(organizationId))) {
    return res.status(400).json({ error: "Identificador, rol u organización no válidos.", code: "INVALID_INPUT" });
  }
  try { return sendResult(res, await sessionRequest(req, `/v1/admin/users/${req.params.id}/role`, { method: "PATCH", body: { role, ...(organizationId === undefined ? {} : { organizationId }) } })); }
  catch (error) { return handleError(res, error); }
});

router.patch("/admin/users/:id/status", requireSession, async (req, res) => {
  if (!validUuid(req.params.id) || typeof req.body?.active !== "boolean") return res.status(400).json({ error: "Se requiere un identificador válido y active como booleano.", code: "INVALID_INPUT" });
  try { return sendResult(res, await sessionRequest(req, `/v1/admin/users/${req.params.id}/status`, { method: "PATCH", body: { active: req.body.active } })); }
  catch (error) { return handleError(res, error); }
});

router.get("/admin/roles", requireSession, async (req, res) => {
  try { return sendResult(res, await sessionRequest(req, "/v1/admin/roles")); }
  catch (error) { return handleError(res, error); }
});

router.get("/admin/audit-logs", requireSession, async (req, res) => {
  const page = req.query.page || "1";
  const pageSize = req.query.pageSize || "50";
  if (Object.keys(req.query).some(key => !["page", "pageSize"].includes(key)) || !/^\d+$/.test(page) || Number(page) < 1 || !/^\d+$/.test(pageSize) || Number(pageSize) < 1 || Number(pageSize) > 100) {
    return res.status(400).json({ error: "La paginación debe tener página positiva y pageSize entre 1 y 100.", code: "INVALID_INPUT" });
  }
  try { return sendResult(res, await sessionRequest(req, `/v1/admin/audit-logs?page=${page}&pageSize=${pageSize}`)); }
  catch (error) { return handleError(res, error); }
});

router.get("/admin/usage/summary", requireSession, async (req, res) => {
  try { return sendResult(res, await sessionRequest(req, "/v1/admin/usage/summary")); }
  catch (error) { return handleError(res, error); }
});

router.get("/admin/organizations/:id/applications", requireSession, async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: "El identificador de organización no es válido.", code: "INVALID_INPUT" });
  try { return sendResult(res, await sessionRequest(req, `/v1/admin/organizations/${req.params.id}/applications`)); }
  catch (error) { return handleError(res, error); }
});

router.post("/admin/organizations/:id/decision", requireSession, async (req, res) => {
  if (!validUuid(req.params.id) || !["active", "rejected", "suspended"].includes(req.body?.status)) return res.status(400).json({ error: "Identificador o estado de organización inválido.", code: "INVALID_INPUT" });
  try { return sendResult(res, await sessionRequest(req, `/v1/admin/organizations/${req.params.id}/decision`, { method: "POST", body: { status: req.body.status } })); }
  catch (error) { return handleError(res, error); }
});

router.post("/admin/organizations/:id/api-access", requireSession, async (req, res) => {
  if (!validUuid(req.params.id) || typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "Identificador o estado de acceso inválido.", code: "INVALID_INPUT" });
  try { return sendResult(res, await sessionRequest(req, `/v1/admin/organizations/${req.params.id}/api-access`, { method: "POST", body: { enabled: req.body.enabled } })); }
  catch (error) { return handleError(res, error); }
});

router.post("/admin/applications/:id/api-access", requireSession, async (req, res) => {
  if (!validUuid(req.params.id) || typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "Identificador o estado de acceso inválido.", code: "INVALID_INPUT" });
  try { return sendResult(res, await sessionRequest(req, `/v1/admin/applications/${req.params.id}/api-access`, { method: "POST", body: { enabled: req.body.enabled } })); }
  catch (error) { return handleError(res, error); }
});

router.delete("/admin/organizations/:organizationId/applications/:applicationId/keys/:keyId", requireSession, async (req, res) => {
  const { organizationId, applicationId, keyId } = req.params;
  if (![organizationId, applicationId, keyId].every(validUuid)) return res.status(400).json({ error: "Los identificadores no son válidos.", code: "INVALID_INPUT" });
  try { return sendResult(res, await sessionRequest(req, `/v1/admin/organizations/${organizationId}/applications/${applicationId}/keys/${keyId}`, { method: "DELETE" })); }
  catch (error) { return handleError(res, error); }
});

module.exports = router;
