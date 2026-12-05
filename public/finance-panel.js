'use strict';

(() => {
  const financeRoot = document.getElementById('finance-view');
  if (!financeRoot) return;

  const money = value => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(value || 0) / 100);
  const formatDate = value => value ? new Date(value).toLocaleString('es-MX') : '—';
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character]);
  let role = 'OPERADOR';
  let currentPage = 1;
  let currentItems = [];
  let currentFilterParams = new URLSearchParams();
  let financeVisible = false;

  const fromInput = document.getElementById('finance-from');
  const toInput = document.getElementById('finance-to');
  const searchForm = document.getElementById('finance-search');
  const detailDialog = document.getElementById('payment-detail');

  function setFinanceTab(name) {
    document.querySelectorAll('[data-finance-tab]').forEach(button => button.classList.toggle('active', button.dataset.financeTab === name));
    document.querySelectorAll('[data-finance-view]').forEach(view => { view.hidden = view.dataset.financeView !== name; });
    if (name === 'overview') loadOverview();
    if (name === 'payments') loadPayments();
    if (name === 'reconciliation') loadDiscrepancies();
  }

  function setAdminView(name) {
    financeVisible = name === 'finance';
    document.querySelectorAll('[data-admin-view]').forEach(button => button.classList.toggle('active', button.dataset.adminView === name));
    document.querySelectorAll('.admin-view').forEach(view => { view.hidden = view.id !== `${name}-view`; });
    if (financeVisible) setFinanceTab('overview');
  }

  function filters() {
    const params = new URLSearchParams();
    if (fromInput.value) params.set('from', fromInput.value);
    if (toInput.value) params.set('to', toInput.value);
    return params;
  }

  async function api(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent('taberna-admin-expired'));
      throw new Error('La sesión administrativa venció. Inicia sesión otra vez.');
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || 'No fue posible obtener la información financiera.');
    }
    return response.status === 204 ? null : response.json();
  }

  function renderError(target, error) {
    target.innerHTML = `<p class="finance-error">${escapeHtml(error.message || 'No fue posible consultar los datos.')}</p>`;
  }

  function statusBadge(status) {
    return `<span class="payment-state" data-status="${escapeHtml(status)}">${escapeHtml(status)}</span>`;
  }

  function renderTable(items, emptyMessage = 'No hay pagos para los filtros seleccionados.') {
    if (!items.length) return `<p class="finance-empty">${escapeHtml(emptyMessage)}</p>`;
    return `<table class="finance-table"><thead><tr><th>Transacción</th><th>Pedido</th><th>Fecha</th><th>Importe</th><th>Estado</th><th></th></tr></thead><tbody>${items.map(item => `
      <tr><td>${escapeHtml(item.provider_transaction_id || item.provider_session_id || item.id)}</td>
      <td>#${escapeHtml(item.order_id)}</td><td>${escapeHtml(formatDate(item.created_at))}</td>
      <td>${escapeHtml(money(item.amount_minor))}</td><td>${statusBadge(item.payment_status)}</td>
      <td><button type="button" data-payment-detail="${escapeHtml(item.id)}">Detalle</button></td></tr>`).join('')}</tbody></table>`;
  }

  async function loadOverview() {
    const root = document.getElementById('finance-recent');
    root.innerHTML = '<p class="finance-empty">Consultando APIBANCO y pagos registrados…</p>';
    try {
      const summary = await api(`/api/admin/finance/overview?${filters()}&groupBy=${encodeURIComponent(document.getElementById('finance-granularity').value)}`);
      document.getElementById('metric-paid').textContent = money(summary.paid_amount_minor);
      document.getElementById('metric-paid-count').textContent = `${summary.paid_count} pagos confirmados`;
      document.getElementById('metric-pending').textContent = money(summary.pending_amount_minor);
      document.getElementById('metric-pending-count').textContent = `${summary.pending_count} pagos por verificar`;
      document.getElementById('metric-total').textContent = summary.total_operations;
      document.getElementById('metric-rejected').textContent = summary.rejected_count;
      document.getElementById('metric-cancelled').textContent = summary.cancelled_count;
      document.getElementById('metric-discrepancies').textContent = summary.discrepancy_count;
      root.innerHTML = renderTable(summary.recent, 'Sin actividad financiera en el periodo.');
      const trend = document.getElementById('finance-trend');
      trend.innerHTML = summary.trend.length ? `<table class="finance-table"><thead><tr><th>Periodo (${escapeHtml(summary.groupBy)})</th><th>Operaciones</th><th>Pagos</th><th>Ventas pagadas</th><th>Pendiente verificación</th></tr></thead><tbody>${summary.trend.map(row => `<tr><td>${escapeHtml(new Date(row.period).toLocaleDateString('es-MX'))}</td><td>${escapeHtml(row.operation_count)}</td><td>${escapeHtml(row.paid_count)}</td><td>${escapeHtml(money(row.paid_amount_minor))}</td><td>${escapeHtml(money(row.pending_amount_minor))}</td></tr>`).join('')}</tbody></table>` : '<p class="finance-empty">Sin datos para mostrar.</p>';
    } catch (error) { renderError(root, error); }
  }

  async function loadPayments() {
    const root = document.getElementById('finance-payments-table');
    const params = filters();
    new FormData(searchForm).forEach((value, key) => { if (String(value).trim()) params.set(key, String(value).trim()); });
    params.set('page', String(currentPage));
    params.set('pageSize', '25');
    currentFilterParams = params;
    root.innerHTML = '<p class="finance-empty">Cargando transacciones…</p>';
    try {
      const result = await api(`/api/admin/finance/payments?${params}`);
      currentItems = result.items;
      root.innerHTML = renderTable(result.items);
      document.getElementById('finance-page-label').textContent = `Página ${result.page} de ${Math.max(result.pages, 1)} · ${result.total} pagos`;
      document.getElementById('finance-prev').disabled = result.page <= 1;
      document.getElementById('finance-next').disabled = result.page >= result.pages;
    } catch (error) { renderError(root, error); }
  }

  async function loadDiscrepancies() {
    const root = document.getElementById('finance-discrepancies');
    try {
      const params = new URLSearchParams({ status: 'RECONCILIATION_REQUIRED', page: '1', pageSize: '100' });
      const result = await api(`/api/admin/finance/payments?${params}`);
      root.innerHTML = renderTable(result.items, 'No hay discrepancias registradas.');
    } catch (error) { renderError(root, error); }
  }

  async function showDetails(id) {
    const content = document.getElementById('payment-detail-content');
    content.innerHTML = '<p class="finance-empty">Consultando detalle…</p>';
    detailDialog.showModal();
    try {
      const result = await api(`/api/admin/finance/payments/${encodeURIComponent(id)}`);
      const payment = result.payment;
      content.innerHTML = `<p class="finance-kicker">PAGO ${escapeHtml(payment.id)}</p><h2>Pedido #${escapeHtml(payment.order_id)}</h2>
        <div class="detail-grid">
          <div><span>Estado</span>${statusBadge(payment.payment_status)}</div>
          <div><span>Importe original</span><strong>${escapeHtml(money(payment.amount_minor))}</strong></div>
          <div><span>Proveedor</span><strong>${escapeHtml(payment.provider)}</strong></div>
          <div><span>Método de pago</span><strong>${escapeHtml(payment.payment_method)}</strong></div>
          <div><span>Sesión APIBANCO</span><strong>${escapeHtml(payment.provider_session_id || '—')}</strong></div>
          <div><span>Transacción bancaria</span><strong>${escapeHtml(payment.provider_transaction_id || '—')}</strong></div>
          <div><span>Cliente</span><strong>${escapeHtml(payment.customer_name || '—')}</strong></div>
          <div><span>Creado</span><strong>${escapeHtml(formatDate(payment.created_at))}</strong></div>
          <div><span>Autorizado</span><strong>${escapeHtml(formatDate(payment.authorized_at))}</strong></div>
          <div><span>Confirmado</span><strong>${escapeHtml(formatDate(payment.confirmed_at))}</strong></div>
        </div><h3>Historial de eventos</h3>
        ${result.events.length ? `<table class="detail-events"><thead><tr><th>Fecha</th><th>Evento</th><th>Estado</th><th>Origen</th></tr></thead><tbody>${result.events.map(event => `<tr><td>${escapeHtml(formatDate(event.created_at))}</td><td>${escapeHtml(event.event_type)}</td><td>${escapeHtml(event.previous_status || '—')} → ${escapeHtml(event.new_status)}</td><td>${escapeHtml(event.event_source)}</td></tr>`).join('')}</tbody></table>` : '<p class="finance-empty">Sin eventos.</p>'}
        <h3>Reconciliaciones</h3>${result.reconciliations.length ? `<ul>${result.reconciliations.map(entry => `<li>${escapeHtml(formatDate(entry.reconciliation_date))} · ${escapeHtml(entry.reconciliation_status)}${entry.discrepancy_type ? ` · ${escapeHtml(entry.discrepancy_type)}` : ''}</li>`).join('')}</ul>` : '<p class="finance-empty">Aún no reconciliado.</p>'}
        <p class="finance-source-note">Reembolsos no disponibles: no existe endpoint bancario de devolución.</p>`;
    } catch (error) { renderError(content, error); }
  }

  document.querySelectorAll('[data-admin-view]').forEach(button => button.addEventListener('click', () => setAdminView(button.dataset.adminView)));
  document.querySelectorAll('[data-finance-tab]').forEach(button => button.addEventListener('click', () => setFinanceTab(button.dataset.financeTab)));
  document.querySelectorAll('[data-open-finance-tab]').forEach(button => button.addEventListener('click', () => setFinanceTab(button.dataset.openFinanceTab)));
  document.getElementById('finance-apply').addEventListener('click', () => { currentPage = 1; loadOverview(); if (document.querySelector('[data-finance-view="payments"]:not([hidden])')) loadPayments(); });
  searchForm.addEventListener('submit', event => { event.preventDefault(); currentPage = 1; loadPayments(); });
  document.getElementById('finance-prev').addEventListener('click', () => { if (currentPage > 1) { currentPage--; loadPayments(); } });
  document.getElementById('finance-next').addEventListener('click', () => { currentPage++; loadPayments(); });
  document.getElementById('payment-detail-close').addEventListener('click', () => detailDialog.close());
  document.addEventListener('click', event => {
    const target = event.target.closest('[data-payment-detail]');
    if (target) showDetails(target.dataset.paymentDetail);
  });
  document.getElementById('finance-reconcile').addEventListener('click', async event => {
    const reason = document.getElementById('reconciliation-reason').value.trim();
    if (reason.length < 5) {
      document.getElementById('reconciliation-result').textContent = 'Escribe un motivo (mínimo 5 caracteres) antes de consultar.';
      return;
    }
    const button = event.currentTarget;
    button.disabled = true;
    document.getElementById('reconciliation-result').textContent = 'Consultando sesiones pendientes con APIBANCO…';
    try {
      const result = await api('/api/admin/finance/reconcile', { method: 'POST', body: JSON.stringify({ limit: 50, reason }) });
      document.getElementById('reconciliation-result').textContent = result.skipped ? 'Hay otra reconciliación en curso.' : `Consultadas: ${result.checked} · Coinciden: ${result.matched} · Discrepancias: ${result.discrepancies} · Errores: ${result.errors}`;
      await loadDiscrepancies();
      await loadOverview();
    } catch (error) { document.getElementById('reconciliation-result').textContent = error.message; }
    finally { button.disabled = false; }
  });
  document.getElementById('report-csv').addEventListener('click', () => { window.location.assign(`/api/admin/finance/report.csv?${filters()}`); });
  document.getElementById('report-pdf').addEventListener('click', () => { window.location.assign(`/api/admin/finance/report.pdf?${filters()}`); });

  window.addEventListener('taberna-admin-ready', event => {
    role = event.detail.role;
    document.getElementById('finance-reconcile').hidden = role === 'OPERADOR';
    setAdminView('orders');
    if (role !== 'OPERADOR') loadDiscrepancies();
  });
  window.addEventListener('taberna-admin-expired', () => { financeVisible = false; });
  setInterval(() => {
    if (!financeVisible) return;
    if (document.querySelector('[data-finance-view="overview"]:not([hidden])')) loadOverview();
    if (document.querySelector('[data-finance-view="payments"]:not([hidden])')) loadPayments();
    if (document.querySelector('[data-finance-view="reconciliation"]:not([hidden])')) loadDiscrepancies();
  }, 60_000);
})();
