import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { lookupClientForAssistant } from '@/lib/assistant';

export const dynamic = 'force-dynamic';

const sha = (s: string) => createHash('sha256').update(s).digest();

/** Compara claves sin filtrar su longitud ni el punto donde difieren. */
function validKey(request: NextRequest, expected: string): boolean {
  const header = request.headers.get('authorization');
  const given = header?.startsWith('Bearer ') ? header.slice(7) : request.headers.get('x-api-key') ?? '';
  return timingSafeEqual(sha(given), sha(expected));
}

/**
 * Consulta de cuenta para el asistente de WhatsApp (GoHighLevel).
 *
 *   POST /api/ghl/cliente
 *   Authorization: Bearer <GHL_API_KEY>      (o cabecera x-api-key)
 *   { "phone": "{{contact.phone}}", "clientCode": "EC039" }   // clientCode es opcional
 *
 * Responde siempre con `status` (verified | ambiguous | not_found | code_mismatch), `message` (texto listo
 * para enviar), `handoff` (pasar a una persona) y `needsClientCode` (pedir el código y volver a consultar).
 * Solo devuelve saldos y productos cuando la identidad quedó verificada.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.GHL_API_KEY;
  if (!secret) return NextResponse.json({ error: 'Integración no configurada' }, { status: 503 });
  if (!validKey(request, secret)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }
  const { phone, clientCode } = (body ?? {}) as { phone?: unknown; clientCode?: unknown };
  if (typeof phone !== 'string' || phone.length > 40) return NextResponse.json({ error: 'Falta el teléfono' }, { status: 400 });
  if (clientCode != null && (typeof clientCode !== 'string' || clientCode.length > 20)) {
    return NextResponse.json({ error: 'Código de cliente inválido' }, { status: 400 });
  }

  const result = await lookupClientForAssistant(prisma, { phone, clientCode });
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
