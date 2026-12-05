import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { buildClientReply, resolveClient } from './assistant';

const clients = [
  { id: 'a', code: 'EC039', phone: '+593-99-510-4926' },
  { id: 'b', code: 'EC040', phone: '0995829642' },
  { id: 'c', code: 'EC041', phone: '+593 99 582 9642' }, // comparte número con EC040
];

describe('Asistente WhatsApp — identificación del cliente', () => {
  it('un teléfono que coincide con una sola ficha se verifica aunque venga con otro formato', () => {
    assert.deepEqual(resolveClient(clients, '593995104926'), { status: 'verified', clientId: 'a' });
    assert.deepEqual(resolveClient(clients, '+1 (593) 99-510-4926'), { status: 'verified', clientId: 'a' });
  });

  it('número compartido por dos fichas: pide el código en lugar de adivinar', () => {
    assert.deepEqual(resolveClient(clients, '+593995829642'), { status: 'ambiguous' });
  });

  it('número desconocido o demasiado corto: no encontrado', () => {
    assert.deepEqual(resolveClient(clients, '+593990000000'), { status: 'not_found' });
    assert.deepEqual(resolveClient(clients, '123'), { status: 'not_found' });
    assert.deepEqual(resolveClient(clients, ''), { status: 'not_found' });
  });

  it('con código: el código y el teléfono deben ser de la misma ficha', () => {
    assert.deepEqual(resolveClient(clients, '+593995829642', 'ec 41'), { status: 'verified', clientId: 'c' });
    assert.deepEqual(resolveClient(clients, '+593995829642', 'EC040'), { status: 'verified', clientId: 'b' });
  });

  it('saber un código ajeno no da acceso: otro teléfono, o un código inexistente, no se distinguen', () => {
    assert.deepEqual(resolveClient(clients, '+593990000000', 'EC039'), { status: 'code_mismatch' });
    assert.deepEqual(resolveClient(clients, '+593995104926', 'EC999'), { status: 'code_mismatch' });
    assert.deepEqual(resolveClient(clients, '+593995104926', 'hola'), { status: 'code_mismatch' });
  });
});

describe('Asistente WhatsApp — mensaje de respuesta', () => {
  const base = { name: 'Piedad Avila', code: 'EC039', credit: 0, pendingVerification: 0, products: [], paymentInstructions: null };

  it('explica de qué se compone el saldo', () => {
    const text = buildClientReply({
      ...base,
      pending: 62.81,
      invoices: [
        { code: 'FAC-0306', concept: 'Pedido #172', total: 364.16, paid: 342.6, balance: 21.56 },
        { code: 'FAC-0307', concept: 'Envío internacional', total: 41.25, paid: 0, balance: 41.25 },
        { code: 'FAC-0300', concept: 'Pedido #170', total: 10, paid: 10, balance: 0 },
      ],
      pendingVerification: 20,
      products: [{ name: 'Set Lancome', quantity: 2, statusLabel: 'En bodega USA' }],
      paymentInstructions: 'Banco: X\nCuenta: 123',
    });
    assert.match(text, /^Hola Piedad,/);
    assert.match(text, /Saldo pendiente: \$62\.81/);
    assert.match(text, /FAC-0306 · Pedido #172: debes \$21\.56 \(pagado \$342\.60 de \$364\.16\)/);
    assert.match(text, /FAC-0307 · Envío internacional: debes \$41\.25 \(total \$41\.25\)/);
    assert.doesNotMatch(text, /FAC-0300/);
    assert.match(text, /comprobantes por \$20\.00 que estamos verificando/);
    assert.match(text, /Set Lancome \(x2\) — En bodega USA/);
    assert.match(text, /Para pagar:\nBanco: X\nCuenta: 123/);
  });

  it('al día no manda datos de pago; con saldo a favor lo dice', () => {
    const paid = buildClientReply({ ...base, pending: 0, invoices: [], paymentInstructions: 'Banco: X' });
    assert.match(paid, /Estás al día/);
    assert.doesNotMatch(paid, /Banco/);
    const credit = buildClientReply({ ...base, pending: 0, credit: 5, invoices: [] });
    assert.match(credit, /\$5\.00 a favor/);
  });

  it('limita la lista de productos', () => {
    const products = Array.from({ length: 13 }, (_, n) => ({ name: `P${n}`, quantity: 1, statusLabel: 'En tránsito' }));
    const text = buildClientReply({ ...base, pending: 0, invoices: [], products });
    assert.match(text, /… y 3 más\./);
    assert.doesNotMatch(text, /P12/);
  });
});
