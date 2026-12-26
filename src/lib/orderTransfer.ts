import 'server-only';
import type { InvoiceLineKind } from '@prisma/client';
import { createInvoice, refreshOrder } from '@/lib/accounting';
import { nextNumber, type Db } from '@/lib/tenant';
import { toCents } from '@/lib/domain/money';
import { splitOrderAmounts, type OrderAmounts } from '@/lib/domain/reassign';

function lineAmount(kind: InvoiceLineKind, a: OrderAmounts): number {
  switch (kind) {
    case 'PRODUCTS': return a.subtotal;
    case 'TAX': return a.taxAmount;
    case 'SERVICE_FEE': return a.serviceFeeAmount;
    case 'EXTRA': return a.extraCharges;
    case 'DISCOUNT': return -a.discountAmount;
    default: throw new Error('La factura del pedido tiene ajustes manuales; corrígela antes de cambiar el cliente');
  }
}

/**
 * Pasa al cliente correcto lo que costaron los productos de pedido que cambian de dueño.
 * Se conserva lo ya cobrado (no se recalcula con las tasas del nuevo cliente):
 *  - pedido completo: el pedido y su factura cambian de cliente;
 *  - parte del pedido: se abre un pedido para el nuevo cliente con su parte proporcional.
 * Lo que el cliente anterior había pagado queda como saldo a su favor (lo aplica `reconcileClient`).
 */
export async function transferOrderCharges(db: Db, input: { orderId: string; productIds: string[]; clientId: string }) {
  const order = await db.order.findUniqueOrThrow({
    where: { id: input.orderId },
    include: {
      products: { select: { id: true, status: true, unitPrice: true, quantity: true } },
      invoice: { include: { lines: { orderBy: { sortOrder: 'asc' } } } },
      benefitUsed: { select: { id: true } },
    },
  });
  const active = order.products.filter((p) => p.status !== 'CANCELLED');
  const moving = active.filter((p) => input.productIds.includes(p.id));
  if (moving.length === 0) return;

  if (moving.length === active.length) {
    if (order.benefitUsed) throw new Error(`El pedido #${order.number} usó un beneficio de referido del cliente anterior; corrígelo desde el pedido`);
    if (order.invoice) {
      await db.paymentAllocation.deleteMany({ where: { invoiceId: order.invoice.id } });
      await db.invoice.update({ where: { id: order.invoice.id }, data: { clientId: input.clientId, paidAmount: 0, status: 'PENDING' } });
    }
    await db.order.update({ where: { id: order.id }, data: { clientId: input.clientId } });
    await db.product.updateMany({ where: { orderId: order.id }, data: { clientId: input.clientId } });
    await refreshOrder(db, order.id);
    return;
  }

  const value = (list: typeof active) => list.reduce((s, p) => s + toCents(p.unitPrice ?? 0) * p.quantity, 0);
  const units = (list: typeof active) => list.reduce((s, p) => s + p.quantity, 0);
  const ratio = value(active) > 0 ? value(moving) / value(active) : units(moving) / units(active);
  const { moved, remaining } = splitOrderAmounts(order, ratio);
  const discountValue = (a: OrderAmounts) => (order.discountType === 'AMOUNT' ? a.discountAmount : order.discountValue);

  const created = await db.order.create({
    data: {
      tenantId: order.tenantId,
      clientId: input.clientId,
      number: await nextNumber(db, order.tenantId, 'order'),
      type: order.type,
      status: order.status,
      orderDate: order.orderDate,
      channel: order.channel,
      notes: `Productos reasignados desde el pedido #${order.number}`,
      taxRatePercent: order.taxRatePercent,
      baseServiceFeePercent: order.baseServiceFeePercent,
      serviceFeePercent: order.serviceFeePercent,
      extraChargesNote: order.extraChargesNote,
      discountType: order.discountType,
      discountValue: discountValue(moved),
      discountReason: order.discountReason,
      courtesyAuthorized: order.courtesyAuthorized,
      courtesyAuthorizedBy: order.courtesyAuthorizedBy,
      courtesyAuthorizedAt: order.courtesyAuthorizedAt,
      ...moved,
    },
  });
  await db.product.updateMany({ where: { id: { in: moving.map((p) => p.id) } }, data: { orderId: created.id, clientId: input.clientId } });
  await db.order.update({ where: { id: order.id }, data: { ...remaining, discountValue: discountValue(remaining) } });

  if (order.invoice) {
    const lines = order.invoice.lines.map((l) => ({ kind: l.kind, description: l.description }));
    await createInvoice(db, {
      tenantId: order.tenantId,
      clientId: input.clientId,
      type: order.invoice.type,
      description: order.invoice.description ?? undefined,
      orderId: created.id,
      issueDate: order.invoice.issueDate,
      lines: lines.map((l) => ({ ...l, description: l.kind === 'PRODUCTS' ? `Productos (${moving.length})` : l.description, amount: lineAmount(l.kind, moved) })),
    });
    await db.invoiceLine.deleteMany({ where: { invoiceId: order.invoice.id } });
    await db.invoice.update({
      where: { id: order.invoice.id },
      data: {
        total: remaining.totalAmount,
        lines: {
          create: lines.map((l, i) => ({
            kind: l.kind,
            description: l.kind === 'PRODUCTS' ? `Productos (${active.length - moving.length})` : l.description,
            amount: lineAmount(l.kind, remaining),
            sortOrder: i,
          })),
        },
      },
    });
  }
  await refreshOrder(db, order.id);
  await refreshOrder(db, created.id);
}
