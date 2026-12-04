'use strict';

const bankResult = document.getElementById('bank-result');
const bankStatus = document.getElementById('bank-http-status');
const bankHistory = document.getElementById('bank-history');
const operationSelect = document.getElementById('bank-operation');
const bankIdFields = document.getElementById('bank-id-fields');
const bankId = document.getElementById('bank-id');
const bankId2 = document.getElementById('bank-id2');
const bankId3 = document.getElementById('bank-id3');
const payloadLabel = document.getElementById('bank-payload-label');
const payloadInput = document.getElementById('bank-payload');
let bankBusy = false;
let operationHistory = [];

const operationSpecs = {
  me: { method: 'GET', path: '/me' },
  usage: { method: 'GET', path: '/usage/summary' },
  applications: { method: 'GET', path: '/applications' },
  createApplication: { method: 'POST', path: '/applications', body: true, example: '{"name":"Aplicación de prueba","environment":"sandbox"}' },
  applicationKeys: { method: 'GET', path: (ids) => `/applications/${ids[0]}/keys`, ids: 1 },
  createKey: { method: 'POST', path: (ids) => `/applications/${ids[0]}/keys`, ids: 1, optionalBody: true, example: '{}' },
  revokeKey: { method: 'DELETE', path: (ids) => `/applications/${ids[0]}/keys/${ids[1]}`, ids: 2 },
  ping: { method: 'POST', path: '/ping' },
  adminOrganizations: { method: 'GET', path: '/admin/organizations' },
  adminUsers: { method: 'GET', path: '/admin/users?page=1&pageSize=50' },
  adminUser: { method: 'GET', path: (ids) => `/admin/users/${ids[0]}`, ids: 1 },
  adminRoles: { method: 'GET', path: '/admin/roles' },
  adminAudit: { method: 'GET', path: '/admin/audit-logs?page=1&pageSize=50' },
  adminUsage: { method: 'GET', path: '/admin/usage/summary' },
  adminOrgApps: { method: 'GET', path: (ids) => `/admin/organizations/${ids[0]}/applications`, ids: 1 },
  adminOrgDecision: { method: 'POST', path: (ids) => `/admin/organizations/${ids[0]}/decision`, ids: 1, body: true, example: '{"status":"active"}' },
  adminOrgAccess: { method: 'POST', path: (ids) => `/admin/organizations/${ids[0]}/api-access`, ids: 1, body: true, example: '{"enabled":true}' },
  adminAppAccess: { method: 'POST', path: (ids) => `/admin/applications/${ids[0]}/api-access`, ids: 1, body: true, example: '{"enabled":true}' },
  adminRevokeKey: { method: 'DELETE', path: (ids) => `/admin/organizations/${ids[0]}/applications/${ids[1]}/keys/${ids[2]}`, ids: 3 },
  adminUserRole: { method: 'PATCH', path: (ids) => `/admin/users/${ids[0]}/role`, ids: 1, body: true, example: '{"role":"org_admin","organizationId":"UUID-de-la-organizacion"}' },
  adminUserStatus: { method: 'PATCH', path: (ids) => `/admin/users/${ids[0]}/status`, ids: 1, body: true, example: '{"active":false}' }
};

function setBusy(value) {
  bankBusy = value;
  document.querySelectorAll('#apibanco button').forEach(button => {
    if (button.id !== 'bank-logout' || !button.hidden) button.disabled = value;
  });
}

function showResult({ status, data, durationMs, error }) {
  bankStatus.textContent = status ? `HTTP ${status}` : '—';
  bankStatus.dataset.ok = status >= 200 && status < 300 ? 'true' : 'false';
  const payload = error ? { error, ...(data ? { details: data } : {}), ...(durationMs !== undefined ? { durationMs } : {}) } : data;
  bankResult.textContent = JSON.stringify(payload ?? null, null, 2);
  const entry = { time: new Date().toLocaleTimeString(), status: status || 'Error', error: error || '', data: payload };
  operationHistory.unshift(entry);
  operationHistory = operationHistory.slice(0, 30);
  renderHistory();
}

function renderHistory() {
  bankHistory.replaceChildren();
  if (!operationHistory.length) {
    const item = document.createElement('li');
    item.className = 'bank-muted';
    item.textContent = 'Aún no hay operaciones.';
    bankHistory.append(item);
    return;
  }
  for (const event of operationHistory) {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = `${event.time} · ${event.status}`;
    const detail = document.createElement('span');
    detail.textContent = event.error || 'Solicitud completada';
    item.append(title, detail);
    bankHistory.append(item);
  }
}

async function callBank(path, options = {}) {
  const response = await fetch(`/api/apibanco${path}`, {
    ...options,
    credentials: 'same-origin',
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
    signal: AbortSignal.timeout(16000)
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    showResult({ status: response.status, data: data?.details, durationMs: data?.durationMs, error: data?.error || 'No se pudo completar la operación.' });
    throw Object.assign(new Error(data?.error || 'Error de solicitud'), { status: response.status });
  }
  showResult({ status: response.status, data: data?.data ?? data, durationMs: data?.durationMs });
  return data;
}

function setStatus(state, message, durationMs) {
  const badge = document.getElementById('bank-status-badge');
  badge.dataset.state = state;
  badge.textContent = ({ connected: 'Conectado', unavailable: 'No disponible', auth: 'Autenticación', timeout: 'Tiempo agotado', error: 'Error interno' })[state] || 'Sin comprobar';
  document.getElementById('bank-status-message').textContent = message;
  document.getElementById('bank-status-time').textContent = durationMs === undefined ? '' : `Respuesta en ${durationMs} ms`;
}

async function checkHealth() {
  const button = document.getElementById('bank-check-health');
  button.disabled = true;
  setStatus('unknown', 'Consultando GET /health/live…');
  try {
    const response = await fetch('/api/apibanco/health', { credentials: 'same-origin', signal: AbortSignal.timeout(12000) });
    const result = await response.json();
    const state = response.ok ? 'connected' : response.status === 401 || response.status === 403 ? 'auth' : response.status === 504 ? 'timeout' : response.status >= 500 ? 'unavailable' : 'error';
    setStatus(state, response.ok ? 'APIBANCO respondió correctamente al chequeo de vida.' : result.error || 'El servicio respondió con error.', result.durationMs);
    showResult({ status: response.status, data: result.data, durationMs: result.durationMs, error: response.ok ? undefined : result.error });
  } catch (error) {
    const state = error.name === 'TimeoutError' || error.name === 'AbortError' ? 'timeout' : 'unavailable';
    setStatus(state, state === 'timeout' ? 'El chequeo superó el tiempo de espera.' : 'No fue posible alcanzar APIBANCO desde el servidor.');
    showResult({ error: state === 'timeout' ? 'Tiempo de espera agotado.' : 'Error de conexión.' });
  } finally { button.disabled = false; }
}

function updateOperationInputs() {
  const spec = operationSpecs[operationSelect.value];
  const count = spec.ids || 0;
  bankIdFields.hidden = count === 0;
  [bankId, bankId2, bankId3].forEach((input, index) => {
    const label = document.getElementById(`bank-id${index ? index + 1 : ''}-label`);
    const visible = index < count;
    if (index === 0) label.hidden = !visible;
    else label.hidden = !visible;
    input.required = visible;
    if (!visible) input.value = '';
  });
  const hasBody = spec.body || spec.optionalBody;
  payloadLabel.hidden = !hasBody;
  payloadInput.required = Boolean(spec.body);
  payloadInput.value = spec.example || '';
  const labels = document.querySelectorAll('#bank-id-fields label');
  labels.forEach((label, index) => {
    label.firstChild.textContent = count === 3 ? ['ID de organización', 'ID de aplicación', 'ID de clave'][index] : count === 2 ? ['ID de aplicación', 'ID de clave'][index] : /User/.test(operationSelect.value) ? 'ID de usuario' : operationSelect.value === 'adminOrgApps' || operationSelect.value.startsWith('adminOrg') ? 'ID de organización' : 'ID de aplicación';
  });
}

async function refreshApplications() {
  const container = document.getElementById('bank-applications');
  try {
    const result = await callBank('/applications');
    container.textContent = JSON.stringify(result.data, null, 2);
  } catch (_) { container.textContent = 'Inicia sesión para consultar las aplicaciones.'; }
}

document.getElementById('bank-check-health').addEventListener('click', checkHealth);
document.getElementById('bank-login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  setBusy(true);
  try {
    await callBank('/login', { method: 'POST', body: JSON.stringify(values) });
    form.reset();
    document.getElementById('bank-logout').hidden = false;
    const profile = await callBank('/me');
    document.getElementById('bank-profile').textContent = JSON.stringify(profile.data);
  } catch (_) { /* El mensaje seguro ya se muestra en el resultado. */ }
  finally { setBusy(false); }
});

document.getElementById('bank-logout').addEventListener('click', async () => {
  try { await callBank('/logout', { method: 'POST' }); } catch (_) {}
  document.getElementById('bank-logout').hidden = true;
  document.getElementById('bank-profile').textContent = 'Sesión cerrada.';
});

document.getElementById('bank-org-form').addEventListener('submit', async event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  if (!values.fullName) delete values.fullName;
  setBusy(true);
  try { await callBank('/organizations', { method: 'POST', body: JSON.stringify(values) }); event.currentTarget.reset(); }
  catch (_) {} finally { setBusy(false); }
});

operationSelect.addEventListener('change', updateOperationInputs);
document.getElementById('bank-run-operation').addEventListener('click', async () => {
  const spec = operationSpecs[operationSelect.value];
  const ids = [bankId.value.trim(), bankId2.value.trim(), bankId3.value.trim()].slice(0, spec.ids || 0);
  if (spec.ids && ids.some(id => !id)) { bankResult.textContent = 'Completa los identificadores requeridos.'; return; }
  let body;
  if (spec.body || (spec.optionalBody && payloadInput.value.trim())) {
    try { body = JSON.parse(payloadInput.value || '{}'); }
    catch { bankResult.textContent = 'El cuerpo debe ser JSON válido.'; return; }
  }
  const path = typeof spec.path === 'function' ? spec.path(ids) : spec.path;
  setBusy(true);
  try { await callBank(path, { method: spec.method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
  catch (_) {} finally { setBusy(false); }
});

document.getElementById('bank-refresh-apps').addEventListener('click', refreshApplications);
document.getElementById('bank-clear-history').addEventListener('click', () => { operationHistory = []; renderHistory(); });
updateOperationInputs();
checkHealth();
