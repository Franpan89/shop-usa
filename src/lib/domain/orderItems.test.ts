/**
 * Eliminar productos de un pedido y quitar/reemplazar sus fotos. Ejecutar con: npm test
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { toCents } from './money';
import { canRemoveProductPhoto, describeProductRemoval, planProductRemoval, productRemovalBlockReason } from './orderItems';
import { photosToDiscard, productPhotoPath } from './photos';

const pricing = { taxRatePercent: 7, serviceRatePercent: 20, extraCharges: 0, discount: null };
const lines = [
  { id: 'a', unitPrice: 50, quantity: 1 },
  { id: 'b', unitPrice: 30, quantity: 2 },
];

describe('Pedidos — eliminar un producto', () => {
  it('solo se puede quitar antes de comprarlo', () => {
    assert.equal(productRemovalBlockReason('PENDING_PAYMENT'), null);
    assert.equal(productRemovalBlockReason('READY_TO_BUY'), null);
    assert.match(productRemovalBlockReason('PURCHASED') ?? '', /Deshacer/);
    assert.match(productRemovalBlockReason('RECEIVED') ?? '', /bodega/);
    assert.match(productRemovalBlockReason('IN_TRANSIT') ?? '', /despachado/);
    assert.match(productRemovalBlockReason('CANCELLED') ?? '', /ya fue eliminado/);
  });

  it('recalcula tax, servicio y total con lo que queda', () => {
    const plan = planProductRemoval({ lines, removeId: 'b', pricing, paidCents: 0 });
    // antes: 110 + 7.70 tax = 117.70; servicio 20 % = 23.54 → 141.24
    assert.equal(plan.before.total, 141.24);
    // después: 50 + 3.50 tax = 53.50; servicio 10.70 → 64.20
    assert.equal(plan.after.subtotal, 50);
    assert.equal(plan.after.tax, 3.5);
    assert.equal(plan.after.serviceFee, 10.7);
    assert.equal(plan.after.total, 64.2);
    assert.equal(plan.remaining, 1);
    assert.equal(plan.orderEmpty, false);
    assert.equal(plan.creditReturnedCents, 0);
  });

  it('si el cliente ya pagó todo, el excedente vuelve a su saldo', () => {
    const plan = planProductRemoval({ lines, removeId: 'b', pricing, paidCents: toCents(141.24) });
    assert.equal(plan.creditReturnedCents, toCents(141.24 - 64.2));
  });

  it('si el pago parcial no supera el nuevo total, no se devuelve nada', () => {
    const plan = planProductRemoval({ lines, removeId: 'b', pricing, paidCents: toCents(40) });
    assert.equal(plan.creditReturnedCents, 0);
  });

  it('un descuento en dólares se conserva y uno en porcentaje se recalcula', () => {
    const amount = planProductRemoval({ lines, removeId: 'b', pricing: { ...pricing, discount: { type: 'AMOUNT', value: 10 } }, paidCents: 0 });
    assert.equal(amount.after.discountAmount, 10);
    assert.equal(amount.after.total, 54.2);
    const percent = planProductRemoval({ lines, removeId: 'b', pricing: { ...pricing, discount: { type: 'PERCENT', value: 10 } }, paidCents: 0 });
    assert.equal(percent.after.discountAmount, 6.42);
    assert.equal(percent.after.total, 57.78);
  });

  it('los otros costos de la compra no cambian al quitar un producto', () => {
    const plan = planProductRemoval({ lines, removeId: 'b', pricing: { ...pricing, extraCharges: 8 }, paidCents: 0 });
    assert.equal(plan.after.extraCharges, 8);
    assert.equal(plan.after.total, 72.2);
  });

  it('al quitar el último producto el pedido queda vacío y se debe cancelar', () => {
    const plan = planProductRemoval({
      lines: [{ id: 'a', unitPrice: 50, quantity: 1 }],
      removeId: 'a',
      pricing: { ...pricing, extraCharges: 8, discount: { type: 'AMOUNT', value: 5 } },
      paidCents: toCents(76.2),
    });
    assert.equal(plan.orderEmpty, true);
    assert.equal(plan.after.total, 0);
    assert.equal(plan.creditReturnedCents, toCents(76.2));
  });

  it('rechaza un producto que no es del pedido', () => {
    assert.throws(() => planProductRemoval({ lines, removeId: 'zzz', pricing, paidCents: 0 }), /no pertenece/);
  });
});

describe('Pedidos — texto de confirmación al eliminar', () => {
  it('explica el nuevo total y el saldo a favor', () => {
    const plan = planProductRemoval({ lines, removeId: 'b', pricing, paidCents: toCents(141.24) });
    const text = describeProductRemoval(plan, 'Zapatos', toCents(141.24));
    assert.match(text, /"Zapatos"/);
    assert.match(text, /\$141\.24 → \$64\.20/);
    assert.match(text, /\$77\.04 quedan como saldo a favor/);
  });

  it('con pago parcial dice cuánto queda pendiente; sin pago no menciona saldo', () => {
    const partial = describeProductRemoval(planProductRemoval({ lines, removeId: 'b', pricing, paidCents: toCents(40) }), 'Zapatos', toCents(40));
    assert.match(partial, /baja a \$24\.20/);
    const unpaid = describeProductRemoval(planProductRemoval({ lines, removeId: 'b', pricing, paidCents: 0 }), 'Zapatos', 0);
    assert.doesNotMatch(unpaid, /saldo/);
  });

  it('avisa que el pedido se cancela al quitar el último producto', () => {
    const plan = planProductRemoval({ lines: [lines[0]], removeId: 'a', pricing, paidCents: toCents(64.2) });
    const text = describeProductRemoval(plan, 'Zapatos', toCents(64.2));
    assert.match(text, /se cancelará/);
    assert.match(text, /\$64\.20\) vuelve a quedar como saldo/);
  });
});

describe('Fotos de productos', () => {
  it('la foto se puede quitar hasta antes de recibir el producto; en Casillero nunca', () => {
    assert.equal(canRemoveProductPhoto('PENDING_PAYMENT', 'PERSONAL_SHOPPER'), true);
    assert.equal(canRemoveProductPhoto('READY_TO_BUY', 'CART'), true);
    assert.equal(canRemoveProductPhoto('PURCHASED', 'PERSONAL_SHOPPER'), true);
    assert.equal(canRemoveProductPhoto('RECEIVED', 'PERSONAL_SHOPPER'), false);
    assert.equal(canRemoveProductPhoto('DELIVERED', 'CART'), false);
    assert.equal(canRemoveProductPhoto('CANCELLED', 'CART'), false);
    assert.equal(canRemoveProductPhoto('RECEIVED', 'CASILLERO'), false);
    assert.equal(canRemoveProductPhoto('PURCHASED', 'CASILLERO'), false);
  });

  const origin = 'https://abc.supabase.co';
  const uuid = '3f2b1c9e-7a44-4d0e-9b61-0c5d8e2f1a77';
  const url = `${origin}/storage/v1/object/public/product-photos/2026/${uuid}.jpg`;

  it('obtiene la ruta del bucket desde la URL pública', () => {
    assert.equal(productPhotoPath(url, origin), `2026/${uuid}.jpg`);
    assert.equal(productPhotoPath(url), `2026/${uuid}.jpg`);
  });

  it('no toca URLs externas, de otro host, de otro bucket o con rutas raras', () => {
    assert.equal(productPhotoPath('https://example.test/foto.jpg', origin), null);
    assert.equal(productPhotoPath(url, 'https://otro.supabase.co'), null);
    assert.equal(productPhotoPath(`${origin}/storage/v1/object/public/payment-proofs/2026/${uuid}.jpg`, origin), null);
    assert.equal(productPhotoPath(`${origin}/storage/v1/object/public/product-photos/../secret.jpg`, origin), null);
    assert.equal(productPhotoPath(`${origin}/storage/v1/object/public/product-photos/2026/${uuid}.jpg/../../x`, origin), null);
    assert.equal(productPhotoPath('no es una url', origin), null);
    assert.equal(productPhotoPath(null, origin), null);
    assert.equal(productPhotoPath('', origin), null);
  });

  it('lista las fotos que sobran al guardar un pedido (quitadas o reemplazadas)', () => {
    assert.deepEqual(photosToDiscard(['u1', 'u2', 'u3', null], ['u1', 'u9', null]), ['u2', 'u3']);
    assert.deepEqual(photosToDiscard(['u1', 'u1'], []), ['u1']);
    assert.deepEqual(photosToDiscard([], ['u1']), []);
    assert.deepEqual(photosToDiscard([null, undefined], []), []);
  });
});
