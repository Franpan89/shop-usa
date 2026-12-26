import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movedWeight, splitOrderAmounts } from './reassign';

test('el costo de los productos se reparte sin perder centavos', () => {
  // 3 productos de $5: subtotal 15, tax 0.98, servicio 10 % 1.60, total 17.58. Se va uno.
  const order = { subtotal: 15, taxAmount: 0.98, serviceFeeAmount: 1.6, extraCharges: 0, discountAmount: 0, totalAmount: 17.58 };
  const { moved, remaining } = splitOrderAmounts(order, 5 / 15);
  assert.deepEqual(moved, { subtotal: 5, taxAmount: 0.33, serviceFeeAmount: 0.53, extraCharges: 0, discountAmount: 0, totalAmount: 5.86 });
  assert.equal(remaining.totalAmount, 11.72);
  assert.equal(remaining.subtotal, 10);
});

test('si se van todos los productos, se va todo el peso', () => {
  assert.equal(movedWeight({ totalWeight: 6.37, totalItems: 5, movedItems: 5 }), 6.37);
});

test('una parte exige el peso, menor al total', () => {
  assert.equal(movedWeight({ totalWeight: 6.37, totalItems: 5, movedItems: 2, weight: 1.5 }), 1.5);
  assert.throws(() => movedWeight({ totalWeight: 6.37, totalItems: 5, movedItems: 2 }), /libras/);
  assert.throws(() => movedWeight({ totalWeight: 6.37, totalItems: 5, movedItems: 2, weight: -1 }), /libras/);
  assert.throws(() => movedWeight({ totalWeight: 6.37, totalItems: 5, movedItems: 2, weight: 6.37 }), /menor/);
});
