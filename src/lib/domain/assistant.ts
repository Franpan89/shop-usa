/**
 * Reglas puras del asistente de WhatsApp / GoHighLevel: quién es el cliente y qué se le puede decir.
 * Sin base de datos para poder probarlas.
 */
import { normalizeClientCode, phonesMatch } from './access';

export interface PhoneClient {
  id: string;
  code: string;
  phone: string;
}

export type Resolution =
  | { status: 'verified'; clientId: string }
  /** el número está en más de una ficha: hay que pedir el código */
  | { status: 'ambiguous' }
  | { status: 'not_found' }
  /** el código no existe o no corresponde a este número (no se distingue, para no revelar nada) */
  | { status: 'code_mismatch' };

/**
 * Identifica al cliente por el teléfono desde el que escribe.
 * Con código de cliente, el código Y el teléfono tienen que corresponder a la misma ficha:
 * saber un código no basta para ver el saldo de otra persona.
 */
export function resolveClient(clients: PhoneClient[], phone: string, clientCode?: string | null): Resolution {
  if (clientCode && clientCode.trim()) {
    const code = normalizeClientCode(clientCode);
    const client = code ? clients.find((c) => c.code === code) : undefined;
    return client && phonesMatch(client.phone, phone) ? { status: 'verified', clientId: client.id } : { status: 'code_mismatch' };
  }
  const matches = clients.filter((c) => phonesMatch(c.phone, phone));
  if (matches.length === 1) return { status: 'verified', clientId: matches[0].id };
  return { status: matches.length === 0 ? 'not_found' : 'ambiguous' };
}

export const UNVERIFIED_MESSAGE = {
  not_found:
    'Hola, no encontramos este número en nuestro sistema. Escríbenos tu código de cliente (por ejemplo EC001) y te ayudamos. Si prefieres, un asesor te atenderá en breve.',
  ambiguous:
    'Hola, este número está asociado a más de una cuenta. Por seguridad, escríbenos tu código de cliente (por ejemplo EC001).',
  code_mismatch: 'No pudimos verificar tu cuenta con esos datos. Un asesor te ayudará en breve.',
} as const;

export interface ReplyInput {
  name: string;
  code: string;
  pending: number;
  credit: number;
  pendingVerification: number;
  invoices: { code: string; concept: string; total: number; paid: number; balance: number }[];
  products: { name: string; quantity: number; statusLabel: string }[];
  paymentInstructions: string | null;
}

const MAX_PRODUCTS = 10;
const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Texto listo para enviar por WhatsApp: saldo, de qué se compone, comprobantes en revisión y productos. */
export function buildClientReply(i: ReplyInput): string {
  const first = i.name.trim().split(/\s+/)[0] || i.name;
  const lines: string[] = [`Hola ${first}, este es el resumen de tu cuenta (${i.code}):`, ''];

  if (i.pending > 0.004) {
    lines.push(`Saldo pendiente: ${usd(i.pending)}`);
    for (const inv of i.invoices.filter((x) => x.balance > 0.004)) {
      lines.push(`• ${inv.code} · ${inv.concept}: debes ${usd(inv.balance)}${inv.paid > 0.004 ? ` (pagado ${usd(inv.paid)} de ${usd(inv.total)})` : ` (total ${usd(inv.total)})`}`);
    }
  } else if (i.credit > 0.004) {
    lines.push(`No tienes saldo pendiente y tienes ${usd(i.credit)} a favor, que se aplica a tu próximo cargo.`);
  } else {
    lines.push('Estás al día: no tienes saldo pendiente.');
  }
  if (i.pending > 0.004 && i.credit > 0.004) lines.push(`Además tienes ${usd(i.credit)} a favor.`);
  if (i.pendingVerification > 0.004) lines.push(`Recibimos comprobantes por ${usd(i.pendingVerification)} que estamos verificando; aún no se descuentan.`);

  if (i.products.length > 0) {
    lines.push('', 'Tus productos:');
    for (const p of i.products.slice(0, MAX_PRODUCTS)) lines.push(`• ${p.quantity > 1 ? `${p.name} (x${p.quantity})` : p.name} — ${p.statusLabel}`);
    if (i.products.length > MAX_PRODUCTS) lines.push(`… y ${i.products.length - MAX_PRODUCTS} más.`);
  }

  if (i.pending > 0.004 && i.paymentInstructions?.trim()) {
    lines.push('', 'Para pagar:', i.paymentInstructions.trim(), 'Recuerda enviar tu comprobante de pago.');
  }
  return lines.join('\n');
}
