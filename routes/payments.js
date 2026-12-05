'use strict';
const crypto = require('node:crypto');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('../database');
const verifiedStatus = require('../services/payment-status');
const apibanco = require('../services/apibanco');
const router = express.Router();
router.use(rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }));

function safeError(res,error) {
  const status=error.status===401?503:error.status===403?503:error.status===429?503:error.status===504?504:error.status>=500?503:error.status||500;
  return res.status(status).json({ error: status===504?'El banco tardó demasiado; consulta el estado antes de volver a intentar.':status===409?'Este pedido ya tiene una solicitud de pago diferente.':'No se pudo procesar el pago. Consulta el estado del pedido antes de volver a intentar.' });
}
async function reconcilePayment(order,sessionId) {
  const result=await apibanco.getCheckoutSession(sessionId);
  const status=verifiedStatus(result,order.total_minor);
  if(['PAID','REJECTED','FAILED','EXPIRED','CANCELLED'].includes(status)) {
    await db.query(`UPDATE pedidos SET payment_status=$1,bank_transaction_id=CASE WHEN $1='PAID' THEN $2::uuid ELSE bank_transaction_id END,payment_confirmed_at=CASE WHEN $1='PAID' THEN now() ELSE payment_confirmed_at END,payment_updated_at=now() WHERE id=$3 AND bank_session_id=$4 AND payment_status IN ('PENDING','PROCESSING','AUTHORIZED')`,[status,result.transactionId||null,order.id,sessionId]);
  } else {
    await db.query(`UPDATE pedidos SET payment_status=$1,payment_updated_at=now() WHERE id=$2 AND bank_session_id=$3 AND payment_status IN ('PENDING','PROCESSING','AUTHORIZED')`,[status,order.id,sessionId]);
  }
  const persisted=await db.query('SELECT payment_status,bank_transaction_id FROM pedidos WHERE id=$1 AND bank_session_id=$2',[order.id,sessionId]);
  return {status:persisted.rows[0]?.payment_status||status,transactionId:persisted.rows[0]?.bank_transaction_id||null};
}
async function authorizedOrder(req,res) {
  const id=Number(req.params.id); const token=req.get('x-order-access-token')||'';
  if (!Number.isSafeInteger(id)||id<1||token.length<32) { res.status(401).json({error:'No tienes acceso a este pedido.'}); return null; }
  const digest=crypto.createHash('sha256').update(token).digest();
  const found=await db.query('SELECT * FROM pedidos WHERE id=$1 AND checkout_token_hash=$2',[id,digest]);
  if (!found.rowCount) { res.status(404).json({error:'Pedido no encontrado.'}); return null; }
  return found.rows[0];
}
router.post('/:id',async(req,res)=>{
  try {
    const order=await authorizedOrder(req,res); if(!order)return;
    if(order.payment_status==='PAID') return res.status(409).json({error:'El pedido ya está pagado.'});
    if(['REJECTED','FAILED','EXPIRED','CANCELLED'].includes(order.payment_status)) return res.status(409).json({error:'El pago terminó. Genera un pedido nuevo para iniciar otro intento.'});
    if(!order.payment_idempotency_key) {
      await db.query(`UPDATE pedidos SET payment_idempotency_key=$1,payment_status='PROCESSING' WHERE id=$2 AND payment_idempotency_key IS NULL AND payment_status IN ('PENDING','PROCESSING')`,[crypto.randomUUID(),order.id]);
      const keyRow=await db.query('SELECT payment_idempotency_key FROM pedidos WHERE id=$1',[order.id]);
      order.payment_idempotency_key=keyRow.rows[0]?.payment_idempotency_key;
    }
    const key=order.payment_idempotency_key;
    const returned=await apibanco.createCheckoutSession({orderId:order.id,amountMinor:Number(order.total_minor),idempotencyKey:key});
    if(typeof returned.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(returned.id)) throw Object.assign(new Error('invalid_checkout_session'),{status:502});
    if(order.bank_session_id&&order.bank_session_id!==returned.id) throw Object.assign(new Error('checkout_session_mismatch'),{status:409});
    if(Number(returned.amountMinor)!==Number(order.total_minor)||returned.currency!=='MXN') throw Object.assign(new Error('checkout_amount_mismatch'),{status:502});
    if(returned.authorizationUrl) {
      let authorizationUrl;
      try { authorizationUrl=new URL(returned.authorizationUrl); } catch { throw Object.assign(new Error('invalid_authorization_url'),{status:502}); }
      if(authorizationUrl.protocol!=='https:'||authorizationUrl.origin!==(process.env.BANK_AUTHORIZATION_ORIGIN||'https://bancokike-45795.web.app')) throw Object.assign(new Error('invalid_authorization_origin'),{status:502});
    }
    await db.query(`UPDATE pedidos SET bank_session_id=$1,payment_method='Banco KIKE',payment_status=CASE WHEN payment_status IN ('PAID','REJECTED','FAILED','EXPIRED','CANCELLED') THEN payment_status ELSE 'PROCESSING' END,payment_updated_at=now() WHERE id=$2 AND payment_status<>'PAID'`,[returned.id,order.id]);
    const verified=await reconcilePayment(order,returned.id);
    res.status(200).json({orderId:order.id,totalMinor:Number(order.total_minor),paymentStatus:verified.status,transactionId:verified.transactionId,authorizationUrl:returned.authorizationUrl||null});
  } catch(error) { safeError(res,error); }
});
router.get('/:id',async(req,res)=>{
  try {
    const order=await authorizedOrder(req,res); if(!order)return;
    if(!order.bank_session_id) return res.json({orderId:order.id,paymentStatus:order.payment_status,totalMinor:Number(order.total_minor)});
    if(['PAID','REJECTED','FAILED','EXPIRED','CANCELLED'].includes(order.payment_status)) return res.json({orderId:order.id,totalMinor:Number(order.total_minor),paymentStatus:order.payment_status,transactionId:order.bank_transaction_id||null});
    const verified=await reconcilePayment(order,order.bank_session_id);
    res.json({orderId:order.id,totalMinor:Number(order.total_minor),paymentStatus:verified.status,transactionId:verified.transactionId});
  } catch(error) { safeError(res,error); }
});
router.delete('/:id',async(req,res)=>{
  try {
    const order=await authorizedOrder(req,res); if(!order)return;
    if(order.payment_status==='PAID') return res.status(409).json({error:'El pedido ya está pagado y no se puede cancelar.'});
    if(!order.bank_session_id) return res.json({orderId:order.id,paymentStatus:order.payment_status});
    const cancelled=await apibanco.cancelCheckoutSession(order.bank_session_id);
    if(cancelled.status!=='cancelled') return res.status(409).json({error:'El banco no permite cancelar esta sesión en su estado actual.'});
    await db.query(`UPDATE pedidos SET payment_status='CANCELLED',payment_updated_at=now() WHERE id=$1 AND bank_session_id=$2 AND payment_status IN ('PENDING','PROCESSING','AUTHORIZED')`,[order.id,order.bank_session_id]);
    res.json({orderId:order.id,paymentStatus:'CANCELLED'});
  } catch(error) { safeError(res,error); }
});
module.exports=router;
