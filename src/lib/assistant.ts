import 'server-only';
import { getClientAccount } from '@/lib/accounting';
import { getSettings, type Db } from '@/lib/tenant';
import { fromCents, toCents } from '@/lib/domain/money';
import { PAYMENT_METHOD_LABEL, PRODUCT_STATUS } from '@/lib/domain/flow';
import { buildClientReply, resolveClient, UNVERIFIED_MESSAGE, type Resolution } from '@/lib/domain/assistant';
import { invoiceCode, orderCode } from '@/lib/logistics';

/**
 * Consulta para el asistente de WhatsApp (GoHighLevel): dado el teléfono desde el que escribe el cliente,
 * devuelve su saldo, de qué se compone, el estado de sus productos y un texto listo para responder.
 * Solo entrega datos cuando la identidad quedó verificada (teléfono, o código + teléfono de la misma ficha).
 */

export type AssistantLookup =
  | {
      status: 'verified';
      client: { name: string; code: string };
      balance: { pending: number; credit: number; paid: number; pendingVerification: number };
      openInvoices: { code: string; concept: string; total: number; paid: number; balance: number }[];
      products: { name: string; quantity: number; order: string | null; status: string }[];
      recentPayments: { date: string; amount: number; method: string }[];
      message: string;
      handoff: false;
      needsClientCode: false;
    }
  | {
      status: Exclude<Resolution['status'], 'verified'>;
      message: string;
      /** true = que lo atienda una persona */
      handoff: boolean;
      /** true = pedirle al cliente su código y volver a consultar con él */
      needsClientCode: boolean;
    };

export async function lookupClientForAssistant(
  db: Db,
  input: { phone: string; clientCode?: string | null },
): Promise<AssistantLookup> {
  const clients = await db.client.findMany({ select: { id: true, code: true, phone: true } });
  const resolution = resolveClient(clients, input.phone, input.clientCode);

  if (resolution.status !== 'verified') {
    return {
      status: resolution.status,
      message: UNVERIFIED_MESSAGE[resolution.status],
      handoff: resolution.status !== 'ambiguous',
      needsClientCode: resolution.status === 'ambiguous' || resolution.status === 'not_found',
    };
  }

  const clientId = resolution.clientId;
  const [client, account, openInvoices, products, proofs, payments, settings] = await Promise.all([
    db.client.findUniqueOrThrow({ where: { id: clientId }, select: { name: true, code: true } }),
    getClientAccount(db, clientId),
    db.invoice.findMany({
      where: { clientId, status: { in: ['PENDING', 'PARTIAL'] } },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
    }),
    db.product.findMany({
      where: { clientId, status: { notIn: ['DELIVERED', 'CANCELLED'] } },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: { order: { select: { number: true } } },
    }),
    db.payment.findMany({ where: { clientId, status: 'PENDING_VERIFICATION' }, select: { amount: true } }),
    db.payment.findMany({ where: { clientId, status: 'APPROVED', kind: 'PAYMENT' }, orderBy: { paidAt: 'desc' }, take: 3 }),
    getSettings(db),
  ]);

  const invoices = openInvoices.map((i) => ({
    code: invoiceCode(i.number),
    concept: i.description ?? 'Factura',
    total: i.total,
    paid: i.paidAmount,
    balance: fromCents(Math.max(0, toCents(i.total) - toCents(i.paidAmount))),
  }));
  const productRows = products.map((p) => ({
    name: p.name,
    quantity: p.quantity,
    order: p.order ? orderCode(p.order.number) : null,
    status: PRODUCT_STATUS[p.status].clientLabel,
  }));
  const pendingVerification = fromCents(proofs.reduce((s, p) => s + toCents(p.amount), 0));

  return {
    status: 'verified',
    client,
    balance: { pending: account.pending, credit: account.credit, paid: account.paid, pendingVerification },
    openInvoices: invoices,
    products: productRows,
    recentPayments: payments.map((p) => ({
      date: p.paidAt.toISOString().slice(0, 10),
      amount: p.amount,
      method: PAYMENT_METHOD_LABEL[p.method] ?? 'Pago',
    })),
    message: buildClientReply({
      name: client.name,
      code: client.code,
      pending: account.pending,
      credit: account.credit,
      pendingVerification,
      invoices,
      products: productRows.map((p) => ({ name: p.name, quantity: p.quantity, statusLabel: p.status })),
      paymentInstructions: settings.paymentInstructions,
    }),
    handoff: false,
    needsClientCode: false,
  };
}
