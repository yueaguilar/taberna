'use strict';

const TRANSACTION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

module.exports = function verifiedPaymentStatus(result, expectedAmountMinor) {
  if(result.status==='paid') {
    const amount=Number(result.amountMinor);
    const validTransaction=typeof result.transactionId==='string'&&TRANSACTION_ID_PATTERN.test(result.transactionId);
    return validTransaction&&Number.isSafeInteger(amount)&&amount===Number(expectedAmountMinor)&&result.currency==='MXN'?'PAID':'PROCESSING';
  }
  return ({authorized:'AUTHORIZED',rejected:'REJECTED',failed:'FAILED',expired:'EXPIRED',cancelled:'CANCELLED',processing:'PROCESSING',requires_customer_authorization:'PENDING'})[result.status]||'PROCESSING';
};