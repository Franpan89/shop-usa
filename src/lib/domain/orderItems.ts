import type { ProductOrigin, ProductStatus } from '@prisma/client';
import { PRODUCT_STATUS_RANK } from './flow';
import { toCents } from './money';
import { computePurchase, type DiscountInput, type PurchaseTotals } from './pricing';

/**
 * Eliminar un producto de un pedido (p. ej. "ya no hay stock").
 *
 * Regla contable: mientras Shop USA no haya comprado el producto no se gastó dinero, así que se
 * puede quitar; el pedido y su factura se recalculan con lo que queda y, si el cliente ya había
 * pagado de más, el excedente vuelve a su saldo (los pagos pertenecen al cliente). Una vez
 * comprado, el dinero ya salió: hay que deshacer la compra antes de poder quitarlo.
 */
export const REMOVABLE_PRODUCT_STATUSES: readonly ProductStatus[] = ['PENDING_PAYMENT', 'READY_TO_BUY'];

/** Motivo por el que NO se puede quitar un producto en ese estado (null = se puede). */
export function productRemovalBlockReason(status: ProductStatus): string | null {
  if (REMOVABLE_PRODUCT_STATUSES.includes(status)) return null;
  if (status === 'CANCELLED') return 'Este producto ya fue eliminado del pedido';
  if (status === 'PURCHASED') return 'El producto ya fue comprado: usa "Deshacer" en la compra antes de eliminarlo';
  return 'El producto ya llegó a bodega o fue despachado; no se puede eliminar del pedido';
}

export interface OrderLine {
  id: string;
  unitPrice: number;
  quantity: number;
}

export interface OrderPricing {
  taxRatePercent: number;
  serviceRatePercent: number;
  extraCharges: number;
  discount: DiscountInput;
}

export interface ProductRemovalPlan {
  before: PurchaseTotals;
  after: PurchaseTotals;
  /** productos que siguen vivos en el pedido */
  remaining: number;
  /** no queda ningún producto: el pedido completo debe cancelarse */
  orderEmpty: boolean;
  /** centavos que el cliente había pagado de más sobre el nuevo total (vuelven a su saldo) */
  creditReturnedCents: number;
}

/**
 * Recalcula el pedido sin el producto indicado, conservando tasa de servicio, tax, otros costos
 * y descuento del pedido original. `lines` son solo los productos vivos (no cancelados).
 */
export function planProductRemoval(input: {
  lines: OrderLine[];
  removeId: string;
  pricing: OrderPricing;
  /** centavos aplicados hoy a la factura del pedido */
  paidCents: number;
}): ProductRemovalPlan {
  if (!input.lines.some((l) => l.id === input.removeId)) throw new Error('El producto no pertenece al pedido');
  const remainingLines = input.lines.filter((l) => l.id !== input.removeId);
  const compute = (lines: OrderLine[]) => computePurchase({ lines, ...pricingArgs(input.pricing) });
  const before = compute(input.lines);
  const orderEmpty = remainingLines.length === 0;
  const after = orderEmpty
    ? computePurchase({ lines: [], ...pricingArgs({ ...input.pricing, extraCharges: 0, discount: null }) })
    : compute(remainingLines);
  return {
    before,
    after,
    remaining: remainingLines.length,
    orderEmpty,
    creditReturnedCents: Math.max(0, input.paidCents - toCents(after.total)),
  };
}

function pricingArgs(p: OrderPricing) {
  return { taxRatePercent: p.taxRatePercent, serviceRatePercent: p.serviceRatePercent, extraCharges: p.extraCharges, discount: p.discount };
}

/**
 * La foto de un producto puede quitarse mientras no haya llegado a bodega. Una vez recibido
 * (y siempre en Casillero, que nace recibido) la foto es el respaldo de la recepción:
 * se puede reemplazar, pero no dejar el producto sin ella.
 */
export function canRemoveProductPhoto(status: ProductStatus, origin: ProductOrigin): boolean {
  if (origin === 'CASILLERO') return false;
  return PRODUCT_STATUS_RANK[status] >= 0 && PRODUCT_STATUS_RANK[status] < PRODUCT_STATUS_RANK.RECEIVED;
}

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Texto de confirmación en español: qué cambia en el pedido y en la cuenta del cliente. */
export function describeProductRemoval(plan: ProductRemovalPlan, productName: string, paidCents: number): string {
  const lines = [`Se eliminará "${productName}" del pedido.`];
  if (plan.orderEmpty) {
    lines.push('• Es el último producto: el pedido completo se cancelará y su factura se anulará.');
    if (paidCents > 0) lines.push(`• Lo pagado (${usd(paidCents)}) vuelve a quedar como saldo a favor del cliente.`);
    return lines.join('\n');
  }
  lines.push(`• Total del pedido: ${usd(toCents(plan.before.total))} → ${usd(toCents(plan.after.total))} (la factura se recalcula con tax y servicio).`);
  if (plan.creditReturnedCents > 0) {
    lines.push(`• El cliente ya había pagado ${usd(paidCents)}: ${usd(plan.creditReturnedCents)} quedan como saldo a favor suyo y se aplican solos a otros cargos pendientes, si los tiene.`);
  } else if (paidCents > 0) {
    lines.push(`• Lo ya pagado (${usd(paidCents)}) se mantiene; el saldo pendiente del pedido baja a ${usd(Math.max(0, toCents(plan.after.total) - paidCents))}.`);
  }
  return lines.join('\n');
}
