'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const apibanco = require('../services/apibanco');

 test('APIBANCO adapter exposes only verified checkout operations', () => {
  assert.deepEqual(Object.keys(apibanco).sort(), ['cancelCheckoutSession', 'createCheckoutSession', 'getCheckoutSession', 'request'].sort());
  assert.equal(typeof apibanco.createCheckoutSession, 'function');
  assert.equal(typeof apibanco.getCheckoutSession, 'function');
  assert.equal(typeof apibanco.cancelCheckoutSession, 'function');
  assert.equal('getMovements' in apibanco, false);
  assert.equal('createRefund' in apibanco, false);
});

test('compatibility matrix documents unsupported banking capabilities explicitly', () => {
  const doc = fs.readFileSync(require('node:path').join(__dirname, '..', 'docs', 'pagos-banco-kike.md'), 'utf8');
  assert.match(doc, /## Matriz de compatibilidad APIBANCO/);
  assert.match(doc, /Movimientos/);
  assert.match(doc, /Devoluciones/);
  assert.match(doc, /Saldos comerciales/);
  assert.match(doc, /Pendiente/);
});
