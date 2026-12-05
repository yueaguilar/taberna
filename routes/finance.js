'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('../database');
const apibanco = require('../services/apibanco');
const verifiedStatus = require('../services/payment-status');
const { recordPaymentState } = require('../services/payment-ledger');
const adminAuth = require('../services/admin-auth');

const router = express.Router();
const READ_ROLES = ['SUPERADMIN', 'ADMIN', 'FINANZAS', 'OPERADOR'];
const RECONCILE_ROLES = ['SUPERADMIN', 'ADMIN', 'FINANZAS'];
const overviewRoles = ['day', 'week', 'month'];
const allowedStatuses = new Set(['PENDING', 'PROCESSING', 'AUTHORIZED', 'PAID', 'REJECTED', 'EXPIRED', 'CANCELLED', 'FAILED', 'RECONCILIATION_REQUIRED']);
const sortColumns = { createdAt: 'p.created_at', amountMinor: 'p.amount_minor', status: 'p.payment_status' };
const dashboardAdvisoryLock = 431729005;

router.use(rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }));
router.use(adminAuth.requireAdmin);

function parseFilters(query) {
  const filters = { from: null, to: null, status: '', search: '', minMinor: null, maxMinor: null };
  if (query.from) {
    const date = new Date(`${query.from}T00:00:00.000Z`);
    if (query.from.length !== 10 || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== query.from) throw Object.assign(new Error('invalid_from_date'), { status: 400 });
    filters.from = query.from;
  }
  if (query.to) {
    const date = new Date(`${query.to}T00:00:00.000Z`);
    if (query.to.length !== 10 || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== query.to) throw Object.assign(new Error('invalid_to_date'), { status: 400 });
    filters.to = query.to;
  }
  if (filters.from && filters.to && filters.from > filters.to) throw Object.assign(new Error('invalid_date_range'), { status: 400 });
  if (query.status) {
    if (!allowedStatuses.has(query.status)) throw Object.assign(new Error('invalid_payment_status'), { status: 400 });
    filters.status = query.status;
  }
  if (query.search) filters.search = String(query.search).trim().slice(0, 120);
  for (const [key, output] of [['minMinor', 'minMinor'], ['maxMinor', 'maxMinor']]) {
    if (query[key] !== undefined && query[key] !== '') {
      const value = Number(query[key]);
      if (!Number.isSafeInteger(value) || value < 0) throw Object.assign(new Error(`invalid_${key}`), { status: 400 });
      filters[output] = value;
    }
  }
  if (filters.minMinor !== null && filters.maxMinor !== null && filters.minMinor > filters.maxMinor) throw Object.assign(new Error('invalid_amount_range'), { status: 400 });
  return filters;
}

function whereFor(filters) {
  const clauses = ['TRUE'];
  const values = [];
  const add = (sql, value) => { values.push(value); clauses.push(sql.replace('?', `$${values.length}`)); };
  if (filters.from) add('p.created_at >= ?::date', filters.from);
  if (filters.to) add("p.created_at < (?::date + INTERVAL '1 day')", filters.to);
  if (filters.status) add('p.payment_status = ?', filters.status);
  if (filters.minMinor !== null) add('p.amount_minor >= ?', filters.minMinor);
  if (filters.maxMinor !== null) add('p.amount_minor <= ?', filters.maxMinor);
  if (filters.search) {
    values.push(`%${filters.search}%`);
    const placeholder = `$${values.length}`;
    clauses.push(`(p.id::text ILIKE ${placeholder} OR p.provider_session_id::text ILIKE ${placeholder} OR p.provider_transaction_id::text ILIKE ${placeholder} OR p.provider_reference ILIKE ${placeholder} OR o.id::text ILIKE ${placeholder})`);
  }
  return { sql: clauses.join(' AND '), values };
}

async function audit(req, action, resourceType, resourceId, result, reason = null, metadata = {}) {
  await db.query(
    `INSERT INTO admin_audit_logs (actor_id,actor_role,action,resource_type,resource_id,result,reason,metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
    [req.admin?.actorId || 'system', req.admin?.role || 'SUPERADMIN', action, resourceType, resourceId || null, result, reason, JSON.stringify(metadata)]
  );
}

function mapProviderStatus(result, orderId, amountMinor) {
  const normalized = verifiedStatus(result, amountMinor);
  const mismatches = [];
  if (Number(result.amountMinor) !== Number(amountMinor)) mismatches.push('amount_mismatch');
  if (result.currency !== 'MXN') mismatches.push('currency_mismatch');
  if (result.orderReference && result.orderReference !== `taberna-${orderId}`) mismatches.push('order_reference_mismatch');
  return { normalized, mismatches };
}

async function reconcilePayment(payment, actor) {
  let result;
  try {
    result = await apibanco.getCheckoutSession(payment.provider_session_id);
  } catch (error) {
    await db.query(
      `INSERT INTO payment_reconciliation (payment_id,local_status,provider_status,discrepancy_type,reconciliation_status,resolution_details)
       VALUES ($1,$2,NULL,'provider_unavailable','ERROR',$3::jsonb)`,
      [payment.id, payment.payment_status, JSON.stringify({ errorCode: error.status || 'upstream_error' })]
    );
    return { paymentId: payment.id, outcome: 'ERROR' };
  }

  const { normalized, mismatches } = mapProviderStatus(result, payment.order_id, payment.amount_minor);
  const hasValidTransaction = result.status !== 'paid' || (typeof result.transactionId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result.transactionId));
  if (!hasValidTransaction) mismatches.push('invalid_transaction');
  const nextStatus = mismatches.length ? 'RECONCILIATION_REQUIRED' : normalized;
  const discrepancyType = mismatches.length ? mismatches.join(',') : null;

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const currentResult = await client.query('SELECT * FROM payments WHERE id=$1 FOR UPDATE', [payment.id]);
    if (!currentResult.rowCount) throw new Error('payment_disappeared');
    const current = currentResult.rows[0];
    const effectiveStatus = current.payment_status === 'PAID' ? 'PAID' : nextStatus;
    const effectiveTransaction = effectiveStatus === 'PAID' ? (current.provider_transaction_id || result.transactionId) : current.provider_transaction_id;
    if (effectiveStatus === 'PAID' && !effectiveTransaction) throw new Error('paid_without_transaction_id');
    if (current.payment_status !== effectiveStatus || (effectiveTransaction && current.provider_transaction_id !== effectiveTransaction)) {
      await client.query(
        `UPDATE payments SET payment_status=$1,provider_transaction_id=COALESCE(provider_transaction_id,$2),
           confirmed_at=CASE WHEN $1='PAID' THEN COALESCE(confirmed_at,now()) ELSE confirmed_at END,updated_at=now()
         WHERE id=$3`,
        [effectiveStatus, effectiveTransaction || null, current.id]
      );
      await client.query(
        `INSERT INTO payment_events (payment_id,previous_status,new_status,event_type,event_source,provider_reference,event_payload)
         VALUES ($1,$2,$3,'reconciled','admin_reconciliation',$4,$5::jsonb)`,
        [current.id, current.payment_status, effectiveStatus, effectiveTransaction || null, JSON.stringify({ providerStatus: result.status, mismatch: discrepancyType })]
      );
    }
    if (effectiveStatus !== 'RECONCILIATION_REQUIRED') {
      await client.query(
        `UPDATE pedidos SET payment_status=$1,bank_transaction_id=CASE WHEN $1='PAID' THEN COALESCE(bank_transaction_id,$2::uuid) ELSE bank_transaction_id END,
           payment_confirmed_at=CASE WHEN $1='PAID' THEN COALESCE(payment_confirmed_at,now()) ELSE payment_confirmed_at END,payment_updated_at=now()
         WHERE id=$3 AND payment_status IN ('PENDING','PROCESSING','AUTHORIZED')`,
        [effectiveStatus, effectiveTransaction || null, current.order_id]
      );
    }
    const reconciliation = await client.query(
      `INSERT INTO payment_reconciliation (payment_id,local_status,provider_status,discrepancy_type,reconciliation_status,resolution_details)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb) RETURNING id`,
      [current.id, current.payment_status, result.status, discrepancyType, discrepancyType ? 'DISCREPANCY' : 'MATCHED', JSON.stringify({ transactionId: result.transactionId || null, amountMinor: result.amountMinor, currency: result.currency })]
    );
    await client.query(
      `INSERT INTO admin_audit_logs (actor_id,actor_role,action,resource_type,resource_id,result,metadata)
       VALUES ($1,$2,'payment.reconcile','payment',$3,$4,$5::jsonb)`,
      [actor.actorId, actor.role, current.id, discrepancyType ? 'ERROR' : 'SUCCESS', JSON.stringify({ reconciliationId: reconciliation.rows[0].id, discrepancyType })]
    );
    await client.query('COMMIT');
    return { paymentId: current.id, outcome: discrepancyType ? 'DISCREPANCY' : 'MATCHED', status: effectiveStatus };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

async function reconcilePendingPayments({ actorId = 'system', role = 'SYSTEM', limit = 50 } = {}) {
  const lockClient = await db.connect();
  let lockHeld = false;
  const actor = { actorId, role };
  try {
    const lock = await lockClient.query('SELECT pg_try_advisory_lock($1) AS acquired', [dashboardAdvisoryLock]);
    lockHeld = lock.rows[0]?.acquired === true;
    if (!lockHeld) return { skipped: true, checked: 0, matched: 0, discrepancies: 0, errors: 0 };
    const pending = await db.query(
      `SELECT p.* FROM payments p
       WHERE p.provider_session_id IS NOT NULL AND p.payment_status IN ('PENDING','PROCESSING','AUTHORIZED','RECONCILIATION_REQUIRED')
       ORDER BY p.updated_at ASC LIMIT $1`, [Math.min(Math.max(Number(limit) || 50, 1), 100)]
    );
    const results = [];
    for (const payment of pending.rows) {
      try { results.push(await reconcilePayment(payment, actor)); }
      catch { results.push({ paymentId: payment.id, outcome: 'ERROR' }); }
    }
    return {
      skipped: false,
      checked: results.length,
      matched: results.filter(item => item.outcome === 'MATCHED').length,
      discrepancies: results.filter(item => item.outcome === 'DISCREPANCY').length,
      errors: results.filter(item => item.outcome === 'ERROR').length
    };
  } finally {
    if (lockHeld) await lockClient.query('SELECT pg_advisory_unlock($1)', [dashboardAdvisoryLock]).catch(() => {});
    lockClient.release();
  }
}

router.get('/dashboard', adminAuth.authorizeRoles(...READ_ROLES), async (req, res, next) => {
  try {
    const filters = parseFilters(req.query);
    const groupBy = overviewRoles.includes(req.query.groupBy) ? req.query.groupBy : 'day';
    const truncUnit = { day: 'day', week: 'week', month: 'month' }[groupBy];
    const { sql, values } = whereFor(filters);
    const summary = await db.query(
      `SELECT COUNT(*)::int AS total_operations,
        COUNT(*) FILTER (WHERE p.payment_status='PAID')::int AS paid_count,
        COUNT(*) FILTER (WHERE p.payment_status IN ('PENDING','PROCESSING','AUTHORIZED','RECONCILIATION_REQUIRED'))::int AS pending_count,
        COUNT(*) FILTER (WHERE p.payment_status='REJECTED')::int AS rejected_count,
        COUNT(*) FILTER (WHERE p.payment_status='CANCELLED')::int AS cancelled_count,
        COALESCE(SUM(p.amount_minor) FILTER (WHERE p.payment_status='PAID'),0)::bigint AS paid_amount_minor,
        COALESCE(SUM(p.amount_minor) FILTER (WHERE p.payment_status IN ('PENDING','PROCESSING','AUTHORIZED','RECONCILIATION_REQUIRED')),0)::bigint AS pending_amount_minor,
        COUNT(*) FILTER (WHERE p.payment_status='RECONCILIATION_REQUIRED')::int AS discrepancy_count
       FROM payments p JOIN pedidos o ON o.id=p.order_id WHERE ${sql}`, values
    );
    const recent = await db.query(
      `SELECT p.id,p.order_id,p.provider_session_id,p.provider_transaction_id,p.amount_minor,p.currency,p.payment_status,p.created_at,p.confirmed_at
       FROM payments p JOIN pedidos o ON o.id=p.order_id WHERE ${sql} ORDER BY p.created_at DESC LIMIT 10`, values
    );
    const trend = await db.query(
      `SELECT date_trunc('${truncUnit}',p.created_at) AS period,
         COUNT(*)::int AS operation_count,
         COUNT(*) FILTER (WHERE p.payment_status='PAID')::int AS paid_count,
         COALESCE(SUM(p.amount_minor) FILTER (WHERE p.payment_status='PAID'),0)::bigint AS paid_amount_minor
       FROM payments p JOIN pedidos o ON o.id=p.order_id WHERE ${sql}
       GROUP BY 1 ORDER BY period DESC LIMIT 120`, values
    );
    res.json({ ...summary.rows[0], currency: 'MXN', balanceAvailable: false, balanceSource: null,
      period: { from: filters.from, to: filters.to }, updatedAt: new Date().toISOString(),
      groupBy, trend: trend.rows, recent: recent.rows });
  } catch (error) { next(error); }
});

router.get('/overview', adminAuth.authorizeRoles(...READ_ROLES), async (req, res, next) => {
  try {
    const filters = parseFilters(req.query);
    const groupBy = overviewRoles.includes(req.query.groupBy) ? req.query.groupBy : 'day';
    const truncUnit = { day: 'day', week: 'week', month: 'month' }[groupBy];
    const { sql, values } = whereFor(filters);
    const summary = await db.query(
      `SELECT COUNT(*)::int AS total_operations,
        COUNT(*) FILTER (WHERE p.payment_status='PAID')::int AS paid_count,
        COUNT(*) FILTER (WHERE p.payment_status IN ('PENDING','PROCESSING','AUTHORIZED','RECONCILIATION_REQUIRED'))::int AS pending_count,
        COUNT(*) FILTER (WHERE p.payment_status='REJECTED')::int AS rejected_count,
        COUNT(*) FILTER (WHERE p.payment_status='CANCELLED')::int AS cancelled_count,
        COALESCE(SUM(p.amount_minor) FILTER (WHERE p.payment_status='PAID'),0)::bigint AS paid_amount_minor,
        COALESCE(SUM(p.amount_minor) FILTER (WHERE p.payment_status IN ('PENDING','PROCESSING','AUTHORIZED','RECONCILIATION_REQUIRED')),0)::bigint AS pending_amount_minor,
        COUNT(*) FILTER (WHERE p.payment_status='RECONCILIATION_REQUIRED')::int AS discrepancy_count
       FROM payments p JOIN pedidos o ON o.id=p.order_id WHERE ${sql}`, values
    );
    const discrepancies = await db.query(
      `SELECT COUNT(*)::int AS count FROM (
         SELECT DISTINCT ON (payment_id) payment_id,reconciliation_status
         FROM payment_reconciliation ORDER BY payment_id,reconciliation_date DESC
       ) latest WHERE reconciliation_status='DISCREPANCY'`
    );
    const recent = await db.query(
      `SELECT p.id,p.order_id,p.provider_session_id,p.provider_transaction_id,p.amount_minor,p.currency,p.payment_status,p.created_at,p.confirmed_at
       FROM payments p JOIN pedidos o ON o.id=p.order_id WHERE ${sql} ORDER BY p.created_at DESC LIMIT 10`, values
    );
    const trend = await db.query(
      `SELECT date_trunc('${truncUnit}',p.created_at) AS period,
         COUNT(*)::int AS operation_count,
         COUNT(*) FILTER (WHERE p.payment_status='PAID')::int AS paid_count,
         COALESCE(SUM(p.amount_minor) FILTER (WHERE p.payment_status='PAID'),0)::bigint AS paid_amount_minor,
         COALESCE(SUM(p.amount_minor) FILTER (WHERE p.payment_status IN ('PENDING','PROCESSING','AUTHORIZED','RECONCILIATION_REQUIRED')),0)::bigint AS pending_amount_minor
       FROM payments p JOIN pedidos o ON o.id=p.order_id WHERE ${sql}
       GROUP BY 1 ORDER BY period DESC LIMIT 120`, values
    );
    res.json({ ...summary.rows[0], discrepancy_count: discrepancies.rows[0].count, currency: 'MXN', balanceAvailable: false, balanceSource: null, groupBy, trend: trend.rows, recent: recent.rows });
  } catch (error) { next(error); }
});

router.get('/payments', adminAuth.authorizeRoles(...READ_ROLES), async (req, res, next) => {
  try {
    const filters = parseFilters(req.query);
    const { sql, values } = whereFor(filters);
    const page = Math.max(1, Math.min(Number.parseInt(req.query.page, 10) || 1, 100000));
    const pageSize = Math.max(1, Math.min(Number.parseInt(req.query.pageSize, 10) || 25, 100));
    const sort = sortColumns[req.query.sort] || sortColumns.createdAt;
    const direction = req.query.direction === 'asc' ? 'ASC' : 'DESC';
    const result = await db.query(
      `SELECT p.id,p.order_id,p.provider,p.provider_session_id,p.provider_transaction_id,p.provider_reference,
         p.amount_minor,p.currency,p.payment_method,p.payment_status,p.authorized_at,p.confirmed_at,p.created_at,p.updated_at,
         o.cliente AS customer_name
       FROM payments p JOIN pedidos o ON o.id=p.order_id
       WHERE ${sql} ORDER BY ${sort} ${direction}, p.id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, pageSize, (page - 1) * pageSize]
    );
    const totalResult = await db.query(
      `SELECT COUNT(*)::int AS total FROM payments p JOIN pedidos o ON o.id=p.order_id WHERE ${sql}`, values
    );
    const total = totalResult.rows[0]?.total || 0;
    res.json({ items: result.rows, page, pageSize, total, pages: Math.ceil(total / pageSize) });
  } catch (error) { next(error); }
});

router.get('/payments/:id', adminAuth.authorizeRoles(...READ_ROLES), async (req, res, next) => {
  try {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id)) return res.status(400).json({ error: 'Identificador de pago no válido.' });
    const payment = await db.query(
      `SELECT p.id,p.order_id,p.provider,p.provider_session_id,p.provider_transaction_id,p.provider_reference,
         p.idempotency_key,p.amount_minor,p.currency,p.payment_method,p.payment_status,p.authorized_at,p.confirmed_at,p.created_at,p.updated_at,
         o.cliente AS customer_name,o.productos
       FROM payments p JOIN pedidos o ON o.id=p.order_id WHERE p.id=$1`, [req.params.id]
    );
    if (!payment.rowCount) return res.status(404).json({ error: 'Pago no encontrado.' });
    const events = await db.query(`SELECT id,previous_status,new_status,event_type,event_source,provider_reference,event_payload,created_at FROM payment_events WHERE payment_id=$1 ORDER BY created_at ASC`, [req.params.id]);
    const reconciliations = await db.query(`SELECT id,local_status,provider_status,discrepancy_type,reconciliation_status,reconciliation_date,resolution_details FROM payment_reconciliation WHERE payment_id=$1 ORDER BY reconciliation_date DESC LIMIT 50`, [req.params.id]);
    res.json({ payment: payment.rows[0], events: events.rows, reconciliations: reconciliations.rows, refundsAvailable: false });
  } catch (error) { next(error); }
});

router.post('/reconcile', rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false }), adminAuth.authorizeRoles(...RECONCILE_ROLES), async (req, res, next) => {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 5 || reason.length > 240) return res.status(400).json({ error: 'El motivo debe tener entre 5 y 240 caracteres.' });
    const result = await reconcilePendingPayments({ actorId: req.admin.actorId, role: req.admin.role, limit: req.body?.limit });
    await audit(req, 'finance.reconciliation.run', 'payment_reconciliation', null, 'SUCCESS', reason, result);
    res.json(result);
  } catch (error) { next(error); }
});

router.get('/report.csv', adminAuth.authorizeRoles(...READ_ROLES), async (req, res, next) => {
  try {
    const filters = parseFilters(req.query);
    const { sql, values } = whereFor(filters);
    const result = await db.query(
      `SELECT p.id,p.order_id,p.provider_session_id,p.provider_transaction_id,p.provider_reference,p.amount_minor,p.currency,p.payment_method,p.payment_status,p.created_at,p.authorized_at,p.confirmed_at
       FROM payments p JOIN pedidos o ON o.id=p.order_id WHERE ${sql} ORDER BY p.created_at DESC LIMIT 10000`, values
    );
    const fields = ['id', 'order_id', 'provider_session_id', 'provider_transaction_id', 'provider_reference', 'amount_minor', 'currency', 'payment_method', 'payment_status', 'created_at', 'authorized_at', 'confirmed_at'];
    const csvValue = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = `\uFEFF${fields.join(',')}\r\n${result.rows.map(row => fields.map(field => csvValue(row[field])).join(',')).join('\r\n')}`;
    await audit(req, 'finance.report.export.csv', 'payment_report', null, 'SUCCESS', null, { rowCount: result.rowCount });
    res.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="taberna-payments.csv"', 'cache-control': 'no-store' }).send(csv);
  } catch (error) { next(error); }
});

router.get('/report.pdf', adminAuth.authorizeRoles(...READ_ROLES), async (req, res, next) => {
  try {
    const PDFDocument = require('pdfkit');
    const filters = parseFilters(req.query);
    const { sql, values } = whereFor(filters);
    const result = await db.query(
      `SELECT p.id,p.order_id,p.provider_session_id,p.provider_transaction_id,p.amount_minor,p.currency,p.payment_status,p.created_at
       FROM payments p JOIN pedidos o ON o.id=p.order_id WHERE ${sql} ORDER BY p.created_at DESC LIMIT 2000`, values
    );
    await audit(req, 'finance.report.export.pdf', 'payment_report', null, 'SUCCESS', null, { rowCount: result.rowCount });
    res.set({ 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="taberna-payments.pdf"', 'cache-control': 'no-store' });
    const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true });
    doc.pipe(res);
    doc.fontSize(18).text('La Taberna | Reporte de pagos', { align: 'left' });
    doc.moveDown(0.5).fontSize(9).fillColor('#555').text(`Generado: ${new Date().toISOString()}  ·  Moneda: MXN  ·  Registros: ${result.rowCount}`);
    if (filters.from || filters.to) doc.text(`Periodo: ${filters.from || 'inicio'} a ${filters.to || 'hoy'}`);
    doc.moveDown().fillColor('#111').fontSize(8);
    for (const row of result.rows) {
      const line = `${row.created_at.toISOString()} | Pedido #${row.order_id} | ${row.payment_status} | ${(Number(row.amount_minor) / 100).toFixed(2)} ${row.currency} | ${row.provider_transaction_id || row.provider_session_id || row.id}`;
      doc.text(line, { width: 520 });
      doc.moveDown(0.25);
    }
    doc.end();
  } catch (error) { next(error); }
});

router.get('/transactions', adminAuth.authorizeRoles(...READ_ROLES), (req, res, next) => {
  req.url = req.url.replace(/^\/transactions/, '/payments');
  return router.handle(req, res, next);
});
router.get('/transactions/:id', adminAuth.authorizeRoles(...READ_ROLES), (req, res, next) => {
  req.url = req.url.replace(/^\/transactions/, '/payments');
  return router.handle(req, res, next);
});
router.get('/reconciliation', adminAuth.authorizeRoles(...READ_ROLES), async (req, res, next) => {
  try {
    const filters = parseFilters(req.query);
    const { sql, values } = whereFor(filters);
    const result = await db.query(
      `SELECT p.id,p.order_id,p.provider_session_id,p.provider_transaction_id,p.amount_minor,p.currency,p.payment_status,
         r.reconciliation_status,r.discrepancy_type,r.reconciliation_date,r.resolution_details
       FROM payments p JOIN pedidos o ON o.id=p.order_id
       LEFT JOIN LATERAL (SELECT * FROM payment_reconciliation r WHERE r.payment_id=p.id ORDER BY reconciliation_date DESC LIMIT 1) r ON true
       WHERE ${sql} ORDER BY p.updated_at DESC LIMIT 100`, values
    );
    res.json({ items: result.rows, updatedAt: new Date().toISOString() });
  } catch (error) { next(error); }
});
router.post('/reconciliation', rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false }), adminAuth.authorizeRoles(...RECONCILE_ROLES), (req, res, next) => {
  req.url = '/reconcile';
  return router.handle(req, res, next);
});
router.get('/reports', adminAuth.authorizeRoles(...READ_ROLES), (req, res, next) => {
  req.url = '/report.csv';
  return router.handle(req, res, next);
});
router.get('/reports/export', adminAuth.authorizeRoles(...READ_ROLES), (req, res, next) => {
  req.url = '/report.csv';
  return router.handle(req, res, next);
});
router.get('/movements', adminAuth.authorizeRoles(...READ_ROLES), (_req, res) => res.status(501).json({ error: 'APIBANCO no dispone de un endpoint bancario de movimientos compatible.', available: false }));
router.get('/refunds', adminAuth.authorizeRoles(...READ_ROLES), (_req, res) => res.status(501).json({ error: 'No existe un endpoint real de devoluciones en APIBANCO.', available: false }));
router.post('/refunds', adminAuth.authorizeRoles('SUPERADMIN', 'ADMIN'), (_req, res) => res.status(501).json({ error: 'No existe un endpoint real de devoluciones en APIBANCO.', available: false }));

router.use((error, _req, res, _next) => {
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 500 ? error.status : 503;
  res.status(status).json({ error: status === 400 ? 'Los filtros o datos solicitados no son válidos.' : 'No fue posible consultar la información financiera.' });
});

module.exports = { router, reconcilePendingPayments };
