import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { productMoneyRows, splitCents } from './statement';
import { pctOfCents, toCents } from './money';

describe('Estado de cuenta detallado — reparto de centavos', () => {
  it('la suma repartida es exactamente el total', () => {
    const parts = splitCents(1852, [499, 3700, 399, 4500, 1999, 8900, 2499, 5999]);
    assert.equal(parts.reduce((s, p) => s + p, 0), 1852);
  });

  it('ejemplo del PDF de referencia: tax 6.5 % sobre $284.95 = $18.52 y las líneas suman lo mismo', () => {
    const subtotals = [4.99, 37, 3.99, 45, 19.99, 89, 24.99, 59.99].map(toCents);
    const subtotal = subtotals.reduce((s, c) => s + c, 0);
    assert.equal(subtotal, 28495);
    const orderTax = pctOfCents(subtotal, 6.5);
    assert.equal(orderTax, 1852);
    const rows = productMoneyRows(subtotals.map((s) => ({ subtotal: s })), orderTax);
    assert.equal(rows.reduce((s, r) => s + r.tax, 0), 1852);
    assert.equal(rows.reduce((s, r) => s + r.total, 0), 28495 + 1852);
    // cada línea queda a ±1 centavo de su tax "ideal"
    rows.forEach((r) => assert.ok(Math.abs(r.tax - r.subtotal * 0.065) <= 1));
  });

  it('un producto cancelado no carga tax y el resto absorbe todo', () => {
    const rows = productMoneyRows(
      [{ subtotal: 1000 }, { subtotal: 5000, cancelled: true }, { subtotal: 1000 }],
      130,
    );
    assert.deepEqual(rows.map((r) => r.tax), [65, 0, 65]);
  });

  it('sin base de reparto no se pierden centavos', () => {
    assert.deepEqual(splitCents(10, [0, 0]), [10, 0]);
    assert.deepEqual(splitCents(0, [100, 200]), [0, 0]);
    assert.deepEqual(splitCents(5, []), []);
  });

  it('reparto parejo con resto: 1 centavo sobrante va a la mayor fracción', () => {
    assert.deepEqual(splitCents(1, [1, 1, 1]), [1, 0, 0]);
    assert.equal(splitCents(100, [1, 1, 1]).reduce((s, p) => s + p, 0), 100);
  });
});
