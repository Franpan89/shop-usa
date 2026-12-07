'use server';

import { revalidatePath } from 'next/cache';
import { safe } from '@/lib/action';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { audit, getTenantId, inTransaction } from '@/lib/tenant';
import {
  defaultInvoiceValues,
  dispatchPkgRefs,
  normalizeInvoiceFields,
  warehouseFor,
  type InvoiceInput,
} from '@/lib/domain/invoices';

/**
 * Facturas de envío de un despacho (documento para aduana). Una por guía IFL: el `guideId` es único,
 * así que guardar dos veces la misma guía actualiza la factura en vez de duplicarla.
 */

/** Despacho del tenant con los PKG que lleva; falla con un mensaje claro si no existe o su destino no tiene bodega. */
async function loadDispatch(dispatchId: string, tenantId: string) {
  const dispatch = await prisma.dispatch.findFirst({ where: { id: dispatchId, tenantId }, include: { pkgs: { select: { number: true } } } });
  if (!dispatch) throw new Error('Despacho no encontrado');
  if (!warehouseFor(dispatch.country)) throw new Error(`El destino ${dispatch.country} no tiene una bodega configurada para la factura`);
  return dispatch;
}

/** Crea la factura de una guía del despacho, o actualiza la que ya tiene. */
export const saveDispatchInvoice = safe(async function saveDispatchInvoice(dispatchId: string, guideId: string, input: InvoiceInput) {
  const user = await requireStaff();
  const tenantId = await getTenantId();
  const dispatch = await loadDispatch(dispatchId, tenantId);

  // La guía tiene que ser un envío (IFL, no anulado) que viaja en un PKG de este despacho.
  const guide = await prisma.guide.findFirst({
    where: { id: guideId, tenantId, series: 'IFL', status: { not: 'VOIDED' }, refCode: { in: dispatchPkgRefs(dispatch.pkgs.map((p) => p.number)) } },
    select: { id: true, code: true, refCode: true },
  });
  if (!guide) throw new Error('Esa guía no viaja en este despacho o está anulada');

  const parsed = normalizeInvoiceFields(input);
  if (!parsed.ok) throw new Error(parsed.error);

  const existing = await prisma.dispatchInvoice.findUnique({ where: { guideId }, select: { id: true } });
  const invoice = await inTransaction(async (tx) => {
    const saved = await tx.dispatchInvoice.upsert({
      where: { guideId },
      create: { tenantId, dispatchId, guideId, guideCode: guide.code, pkgRef: guide.refCode, ...parsed.value, createdBy: user.name },
      update: { dispatchId, guideCode: guide.code, pkgRef: guide.refCode, ...parsed.value, updatedBy: user.name },
    });
    await audit(tx, {
      userName: user.name,
      action: existing ? 'dispatchInvoice.update' : 'dispatchInvoice.create',
      entity: 'DispatchInvoice',
      entityId: saved.id,
      data: { guide: guide.code, dispatchId },
    });
    return saved;
  });
  revalidatePath(`/despachos/${dispatchId}`);
  return { invoiceId: invoice.id, created: !existing };
});

/**
 * Crea de una vez las facturas que faltan con los datos del sistema (para imprimir todas).
 * Las guías a las que les falta algún dato obligatorio no se crean: se devuelven para llenarlas a mano.
 */
export const createMissingInvoices = safe(async function createMissingInvoices(dispatchId: string) {
  const user = await requireStaff();
  const tenantId = await getTenantId();
  const dispatch = await loadDispatch(dispatchId, tenantId);

  const guides = await prisma.guide.findMany({
    where: { tenantId, series: 'IFL', status: { not: 'VOIDED' }, invoice: null, refCode: { in: dispatchPkgRefs(dispatch.pkgs.map((p) => p.number)) } },
    include: { shipper: true, consignee: true },
    orderBy: { number: 'asc' },
    take: 500,
  });

  const data: {
    tenantId: string; dispatchId: string; guideId: string; guideCode: string; pkgRef: string | null; createdBy: string;
    shipperName: string; shipperId: string | null; shipperAddress: string | null; shipperPhone: string | null;
    consigneeName: string; consigneeId: string | null; consigneeAddress: string | null; consigneePhone: string | null;
    contents: string; declaredValue: number; itemCount: number; notes: string | null;
  }[] = [];
  const incomplete: string[] = [];
  for (const g of guides) {
    const parsed = normalizeInvoiceFields(
      defaultInvoiceValues({ shipper: g.shipper, consignee: g.consignee, contents: g.contents, declaredValue: g.declaredValue, itemCount: g.itemCount }),
    );
    if (!parsed.ok) {
      incomplete.push(g.code);
      continue;
    }
    data.push({ tenantId, dispatchId, guideId: g.id, guideCode: g.code, pkgRef: g.refCode, createdBy: user.name, ...parsed.value });
  }

  let created = 0;
  if (data.length) {
    created = await inTransaction(async (tx) => {
      // skipDuplicates: si otra persona creó una factura justo ahora, esa guía se salta en vez de fallar.
      const { count } = await tx.dispatchInvoice.createMany({ data, skipDuplicates: true });
      await audit(tx, { userName: user.name, action: 'dispatchInvoice.createMissing', entity: 'Dispatch', entityId: dispatchId, data: { created: count } });
      return count;
    });
  }
  revalidatePath(`/despachos/${dispatchId}`);
  return { created, incomplete };
});
