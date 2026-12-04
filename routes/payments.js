'use strict';
const crypto = require('node:crypto');
const express = require('express');
const db = require('../database');
const verifiedStatus = require('../services/payment-status');
const router = express.Router();

function config() {
  if (!process.env.APIBANCO_API_KEY) throw Object.assign(new Error('payment_not_configured'), { status: 503, publicMessage: 'El pago con Banco KIKE no está configurado.' });
  let base;
  try { base = new URL(process.env.APIBANCO_BASE_URL || 'https://apibanco-4ytc.onrender.com'); } catch { throw Object.assign(new Error('invalid_gateway_url'), { status: 503 }); }
  if (base.protocol !== 'https:' && process.env.NODE_ENV === 'production') throw Object.assign(new Error('gateway_https_required'), { status: 503 });
  return base.origin;
}
async function gateway(path, { method='GET', body, idempotency }={}) {
  const controller = new AbortController(); const timeout = setTimeout(()=>controller.abort(),10000);
  try {
    const response = await fetch(new URL(path, config()), { method, signal:controller.signal, headers:{ accept:'application/json', authorization:`Bearer ${process.env.APIBANCO_API_KEY}`, ...(body ? {'content-type':'application/json'}:{}), ...(idempotency ? {'idempotency-key':idempotency}: {}) }, ...(body ? {body:JSON.stringify(body)}:{}) });
    const data=await response.json().catch(()=>({}));
    if (!response.ok) throw Object.assign(new Error('gateway_error'), { status: response.status, upstream: data.error });
    return data;
  } catch(error) {
    if (error.name==='AbortError') throw Object.assign(new Error('gateway_timeout'),{status:504});
    throw error;
  } finally { clearTimeout(timeout); }
}
function safeError(res,error) {
  const status=error.status===401?503:error.status===403?503:error.status===429?503:error.status===504?504:error.status>=500?503:error.status||500;
  return res.status(status).json({ error: status===504?'El banco tardó demasiado; consulta el estado antes de volver a intentar.':status===409?'Este pedido ya tiene una solicitud de pago diferente.':'No se pudo procesar el pago. Consulta el estado del pedido antes de volver a intentar.' });
}
async function reconcilePayment(order,sessionId) {
  const result=await gateway(`/v1/checkout/sessions/${sessionId}`);
  const status=verifiedStatus(result,order.total_minor);
  if(status==='PAID') await db.query(`UPDATE pedidos SET payment_status='PAID',bank_transaction_id=$1,payment_confirmed_at=now() WHERE id=$2 AND bank_session_id=$3 AND payment_status<>'PAID'`,[result.transactionId,order.id,sessionId]);
  else if(['REJECTED','FAILED'].includes(status)) await db.query(`UPDATE pedidos SET payment_status=$1 WHERE id=$2 AND bank_session_id=$3 AND payment_status<>'PAID'`,[status,order.id,sessionId]);
  return {status,transactionId:status==='PAID'?result.transactionId:null};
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
    if(!order.payment_idempotency_key) {
      await db.query(`UPDATE pedidos SET payment_idempotency_key=$1,payment_status='PROCESSING' WHERE id=$2 AND payment_idempotency_key IS NULL AND payment_status IN ('PENDING','PROCESSING')`,[crypto.randomUUID(),order.id]);
      const keyRow=await db.query('SELECT payment_idempotency_key FROM pedidos WHERE id=$1',[order.id]);
      order.payment_idempotency_key=keyRow.rows[0]?.payment_idempotency_key;
    }
    const key=order.payment_idempotency_key;
    const returned=await gateway('/v1/checkout/sessions',{method:'POST',idempotency:key,body:{orderReference:`taberna-${order.id}`,amountMinor:Number(order.total_minor),currency:'MXN',returnUrl:`${process.env.PUBLIC_BASE_URL||'https://lataberna.mx'}/pago/retorno`}});
    if(typeof returned.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(returned.id)) throw Object.assign(new Error('invalid_checkout_session'),{status:502});
    if(order.bank_session_id&&order.bank_session_id!==returned.id) throw Object.assign(new Error('checkout_session_mismatch'),{status:409});
    await db.query(`UPDATE pedidos SET bank_session_id=$1,payment_method='Banco KIKE',payment_status=CASE WHEN payment_status IN ('PAID','REJECTED','FAILED') THEN payment_status ELSE 'PROCESSING' END WHERE id=$2 AND payment_status<>'PAID'`,[returned.id,order.id]);
    const verified=await reconcilePayment(order,returned.id);
    res.status(200).json({orderId:order.id,totalMinor:Number(order.total_minor),paymentStatus:verified.status,transactionId:verified.transactionId,authorizationUrl:returned.authorizationUrl||null});
  } catch(error) { safeError(res,error); }
});
router.get('/:id',async(req,res)=>{
  try {
    const order=await authorizedOrder(req,res); if(!order)return;
    if(!order.bank_session_id) return res.json({orderId:order.id,paymentStatus:order.payment_status,totalMinor:Number(order.total_minor)});
    const verified=await reconcilePayment(order,order.bank_session_id);
    res.json({orderId:order.id,totalMinor:Number(order.total_minor),paymentStatus:verified.status,transactionId:verified.transactionId});
  } catch(error) { safeError(res,error); }
});
module.exports=router;
