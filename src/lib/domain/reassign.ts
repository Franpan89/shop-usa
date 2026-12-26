import { fromCents, toCents } from './money';

export interface OrderAmounts {
  subtotal: number;
  taxAmount: number;
  serviceFeeAmount: number;
  extraCharges: number;
  discountAmount: number;
  totalAmount: number;
}

/**
 * Reparte los montos ya cobrados de un pedido cuando parte de sus productos cambia de cliente.
 * `ratio` = valor de los productos que se van / valor de todos. Lo que se va más lo que queda
 * siempre suma exactamente lo original (no se pierde ni se inventa un centavo).
 */
export function splitOrderAmounts(order: OrderAmounts, ratio: number): { moved: OrderAmounts; remaining: OrderAmounts } {
  const keys = ['subtotal', 'taxAmount', 'serviceFeeAmount', 'extraCharges', 'discountAmount'] as const;
  const moved = {} as OrderAmounts;
  const remaining = {} as OrderAmounts;
  for (const k of keys) {
    const all = toCents(order[k]);
    const part = Math.round(all * ratio);
    moved[k] = fromCents(part);
    remaining[k] = fromCents(all - part);
  }
  const total = (a: OrderAmounts) => toCents(a.subtotal) + toCents(a.taxAmount) + toCents(a.serviceFeeAmount) + toCents(a.extraCharges) - toCents(a.discountAmount);
  const movedTotal = total(moved);
  moved.totalAmount = fromCents(movedTotal);
  remaining.totalAmount = fromCents(toCents(order.totalAmount) - movedTotal);
  return { moved, remaining };
}

/**
 * Cuánto peso de un consolidado cambia de cliente junto con sus productos.
 * Si se van todos, se va todo el peso; si se va solo una parte, el sistema no puede
 * adivinarlo y el personal lo indica.
 */
export function movedWeight(input: { totalWeight: number; totalItems: number; movedItems: number; weight?: number | null }): number {
  if (input.movedItems >= input.totalItems) return input.totalWeight;
  const weight = fromCents(toCents(Number(input.weight) || 0));
  if (!(weight > 0)) throw new Error('Indica cuántas libras pesan los productos que cambian de cliente');
  if (toCents(weight) >= toCents(input.totalWeight)) {
    throw new Error(`El peso debe ser menor al total del envío (${input.totalWeight.toFixed(2)} lb)`);
  }
  return weight;
}
