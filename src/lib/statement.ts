import 'server-only';
import type { InvoiceLineKind, InvoiceStatus, InvoiceType, PaymentKind, PaymentStatus } from '@prisma/client';
import { getClientAccount, getStatement, type StatementRow } from '@/lib/accounting';
import { getSettings, type Db } from '@/lib/tenant';
import { fromCents, toCents } from '@/lib/domain/money';
import { productMoneyRows } from '@/lib/domain/statement';
import {
  INVOICE_STATUS,
  INVOICE_TYPE,
  ORDER_STATUS,
  ORDER_TYPE,
  PAYMENT_METHOD_LABEL,
  PAYMENT_STATUS,
  PRODUCT_STATUS,
  type StatusMeta,
} from '@/lib/domain/flow';
import { invoiceCode, orderCode } from '@/lib/logistics';

/**
 * Estado de cuenta detallado del cliente: el documento que se imprime / se manda por WhatsApp.
 * Responde, factura por factura, QUÉ se cobra, CUÁNTO se ha pagado, CON QUÉ pagos y POR QUÉ falta lo que falta.
 */

export interface StatementProduct {
  name: string;
  quantity: number;
  unitPrice: number;
  detail: string;
  statusLabel: string;
  cancelled: boolean;
  subtotal: number;
  tax: number;
  total: number;
}

export interface StatementOrderInfo {
  id: string;
  code: string;
  typeLabel: string;
  status: StatusMeta;
  date: Date;
  href: string;
  taxRatePercent: number;
  serviceFeePercent: number;
  baseServiceFeePercent: number;
  benefitApplied: boolean;
  courtesy: { by: string | null; at: Date | null } | null;
  cancelReason: string | null;
  products: StatementProduct[];
}

export interface StatementShippingInfo {
  categoryName: string | null;
  realWeight: number;
  billableWeight: number | null;
  pricePerLb: number | null;
  unitLabel: string | null;
  items: { name: string; quantity: number }[];
}

export interface StatementApplication {
  paymentId: string;
  date: Date;
  methodLabel: string;
  reference: string | null;
  note: string | null;
  amount: number;
}

export interface StatementInvoice {
  id: string;
  code: string;
  type: InvoiceType;
  typeLabel: string;
  description: string;
  status: InvoiceStatus;
  statusMeta: StatusMeta;
  issueDate: Date;
  total: number;
  paid: number;
  balance: number;
  lines: { kind: InvoiceLineKind; description: string; amount: number }[];
  order: StatementOrderInfo | null;
  shipping: StatementShippingInfo | null;
  /** Pagos que cubrieron esta factura, en orden. */
  applications: StatementApplication[];
  /** Explicaciones en lenguaje claro: por qué está pagada, parcial o pendiente. */
  notes: string[];
}

export interface StatementPayment {
  id: string;
  date: Date;
  methodLabel: string;
  reference: string | null;
  note: string | null;
  kind: PaymentKind;
  status: PaymentStatus;
  statusMeta: StatusMeta;
  amount: number;
  fromClient: boolean;
  rejectionReason: string | null;
  /** Factura que el cliente indicó al pagar. */
  targetCode: string | null;
  applications: { invoiceCode: string; concept: string; amount: number }[];
  /** Lo que sobró y quedó como saldo a favor (solo pagos aprobados). */
  unapplied: number;
}

export interface StatementSummary {
  charged: number;
  paid: number;
  credits: number;
  pending: number;
  credit: number;
  pendingVerification: number;
  pendingVerificationCount: number;
  cancelledInvoices: number;
}

export interface StatementDocumentData {
  client: { id: string; name: string; code: string; country: string; city: string; phone: string };
  issuedAt: Date;
  summary: StatementSummary;
  invoices: StatementInvoice[];
  payments: StatementPayment[];
  movements: StatementRow[];
  paymentInstructions: string | null;
}

const UNIT_LABEL = { HALF_LB: 'fracciones de 0.5 lb', LB: 'libra completa' } as const;

export async function getStatementDocument(
  db: Db,
  clientId: string,
  opts: { staffLinks?: boolean } = {},
): Promise<StatementDocumentData | null> {
  const client = await db.client.findUnique({
    where: { id: clientId },
    select: { id: true, name: true, code: true, country: true, city: true, phone: true },
  });
  if (!client) return null;

  const [account, movements, invoices, payments, settings] = await Promise.all([
    getClientAccount(db, clientId),
    getStatement(db, clientId, opts),
    db.invoice.findMany({
      where: { clientId },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
      include: {
        lines: { orderBy: { sortOrder: 'asc' } },
        allocations: { include: { payment: true } },
        order: { include: { products: { orderBy: { createdAt: 'asc' } }, benefitUsed: { select: { id: true } } } },
        consolidation: { include: { products: { select: { name: true, quantity: true }, orderBy: { createdAt: 'asc' } } } },
      },
    }),
    db.payment.findMany({
      where: { clientId },
      orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }],
      include: { allocations: { include: { invoice: { select: { number: true, description: true, type: true } } } } },
    }),
    getSettings(db),
  ]);

  const invoiceById = new Map(invoices.map((i) => [i.id, i]));
  const proofs = payments.filter((p) => p.status === 'PENDING_VERIFICATION');

  const detailed: StatementInvoice[] = invoices
    .filter((i) => i.status !== 'CANCELLED')
    .map((i) => {
      const totalC = toCents(i.total);
      const paidC = toCents(i.paidAmount);
      const balanceC = Math.max(0, totalC - paidC);

      const applications: StatementApplication[] = [...i.allocations]
        .sort((a, b) => a.payment.paidAt.getTime() - b.payment.paidAt.getTime())
        .map((a) => ({
          paymentId: a.paymentId,
          date: a.payment.paidAt,
          methodLabel: PAYMENT_METHOD_LABEL[a.payment.method] ?? 'Pago',
          reference: a.payment.reference,
          note: a.payment.note,
          amount: a.amount,
        }));

      const o = i.order;
      let order: StatementOrderInfo | null = null;
      if (o) {
        const rows = productMoneyRows(
          o.products.map((p) => ({
            subtotal: Math.round(toCents(p.unitPrice ?? 0) * (p.quantity > 0 ? p.quantity : 0)),
            cancelled: p.status === 'CANCELLED',
          })),
          toCents(o.taxAmount),
        );
        order = {
          id: o.id,
          code: orderCode(o.number),
          typeLabel: ORDER_TYPE[o.type].label,
          status: ORDER_STATUS[o.status],
          date: o.orderDate,
          href: opts.staffLinks ? `/pedidos/${o.id}` : `/portal/pedidos/${o.id}`,
          taxRatePercent: o.taxRatePercent,
          serviceFeePercent: o.serviceFeePercent,
          baseServiceFeePercent: o.baseServiceFeePercent,
          benefitApplied: !!o.benefitUsed,
          courtesy: o.courtesyAuthorized ? { by: o.courtesyAuthorizedBy, at: o.courtesyAuthorizedAt } : null,
          cancelReason: o.cancelReason,
          products: o.products.map((p, idx) => ({
            name: p.name,
            quantity: p.quantity,
            unitPrice: p.unitPrice ?? 0,
            detail: [p.storeName, p.variant].filter(Boolean).join(' · '),
            statusLabel: PRODUCT_STATUS[p.status].clientLabel,
            cancelled: p.status === 'CANCELLED',
            subtotal: fromCents(rows[idx].subtotal),
            tax: fromCents(rows[idx].tax),
            total: fromCents(rows[idx].total),
          })),
        };
      }

      const c = i.consolidation;
      const shipping: StatementShippingInfo | null = c
        ? {
            categoryName: c.shippingCategoryName,
            realWeight: c.realWeight,
            billableWeight: c.billableWeight,
            pricePerLb: c.pricePerLb,
            unitLabel: c.billingUnit ? UNIT_LABEL[c.billingUnit] : null,
            items: c.products.map((p) => ({ name: p.name, quantity: p.quantity })),
          }
        : null;

      const notes: string[] = [];
      if (i.status === 'PAID') {
        notes.push(
          applications.length > 0
            ? `Pagada en su totalidad con ${applications.length === 1 ? '1 pago' : `${applications.length} pagos`}.`
            : 'Sin saldo por pagar.',
        );
      } else if (i.status === 'PARTIAL') {
        notes.push(`Pago parcial: se han abonado ${fmt(i.paidAmount)} de ${fmt(i.total)}. Faltan ${fmt(fromCents(balanceC))}.`);
      } else {
        notes.push(`Todavía no tiene pagos aplicados. Saldo por pagar: ${fmt(fromCents(balanceC))}.`);
      }
      const targeted = proofs.filter((p) => p.targetInvoiceId === i.id);
      if (targeted.length > 0 && i.status !== 'PAID') {
        const sum = targeted.reduce((s, p) => s + toCents(p.amount), 0);
        notes.push(`Hay ${targeted.length === 1 ? 'un comprobante' : `${targeted.length} comprobantes`} por verificar (${fmt(fromCents(sum))}); aún no se descuenta del saldo.`);
      }
      if (order?.courtesy && i.status !== 'PAID') {
        notes.push(`Compra autorizada a crédito${order.courtesy.by ? ` por ${order.courtesy.by}` : ''}: el saldo queda como cuenta por pagar.`);
      }
      if (order?.benefitApplied) {
        notes.push(`Beneficio por referido aplicado: tasa de servicio ${order.serviceFeePercent}% en lugar de ${order.baseServiceFeePercent}%.`);
      }

      return {
        id: i.id,
        code: invoiceCode(i.number),
        type: i.type,
        typeLabel: INVOICE_TYPE[i.type],
        description: i.description ?? INVOICE_TYPE[i.type],
        status: i.status,
        statusMeta: INVOICE_STATUS[i.status],
        issueDate: i.issueDate,
        total: i.total,
        paid: i.paidAmount,
        balance: fromCents(balanceC),
        lines: i.lines.map((l) => ({ kind: l.kind, description: l.description, amount: l.amount })),
        order,
        shipping,
        applications,
        notes,
      };
    });

  const paymentRows: StatementPayment[] = payments.map((p) => {
    const applied = p.allocations.reduce((s, a) => s + toCents(a.amount), 0);
    const target = p.targetInvoiceId ? invoiceById.get(p.targetInvoiceId) : undefined;
    return {
      id: p.id,
      date: p.paidAt,
      methodLabel: PAYMENT_METHOD_LABEL[p.method] ?? 'Pago',
      reference: p.reference,
      note: p.note,
      kind: p.kind,
      status: p.status,
      statusMeta: PAYMENT_STATUS[p.status],
      amount: p.amount,
      fromClient: p.source === 'CLIENT',
      rejectionReason: p.rejectionReason,
      targetCode: target ? invoiceCode(target.number) : null,
      applications: [...p.allocations]
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((a) => ({
          invoiceCode: invoiceCode(a.invoice.number),
          concept: a.invoice.description ?? INVOICE_TYPE[a.invoice.type],
          amount: a.amount,
        })),
      unapplied: p.status === 'APPROVED' ? fromCents(Math.max(0, toCents(p.amount) - applied)) : 0,
    };
  });

  const approved = payments.filter((p) => p.status === 'APPROVED');
  const sumOf = (list: { amount: number }[]) => fromCents(list.reduce((s, p) => s + toCents(p.amount), 0));

  return {
    client,
    issuedAt: new Date(),
    summary: {
      charged: account.charged,
      paid: sumOf(approved.filter((p) => p.kind === 'PAYMENT')),
      credits: sumOf(approved.filter((p) => p.kind === 'CREDIT_ADJUSTMENT')),
      pending: account.pending,
      credit: account.credit,
      pendingVerification: sumOf(proofs),
      pendingVerificationCount: proofs.length,
      cancelledInvoices: invoices.length - detailed.length,
    },
    invoices: detailed,
    payments: paymentRows,
    movements,
    paymentInstructions: settings.paymentInstructions,
  };
}

const fmt = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
