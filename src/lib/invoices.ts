import 'server-only';
import prisma from '@/lib/prisma';
import { getTenantId } from '@/lib/tenant';
import {
  defaultInvoiceValues,
  dispatchPkgRefs,
  invoiceFileName,
  invoiceToFormValues,
  warehouseFor,
  type InvoiceFormValues,
  type InvoiceView,
} from '@/lib/domain/invoices';

/** Una guía de envío del despacho con lo necesario para facturarla (serializable). */
export interface DispatchGuideRow {
  guideId: string;
  code: string;
  /** PKG381: la caja en que viaja. */
  pkgRef: string | null;
  shipperName: string;
  consigneeName: string;
  /** Lo que el sistema precarga si todavía no hay factura (o para "restablecer"). */
  defaults: InvoiceFormValues;
  invoice: { id: string; values: InvoiceFormValues; issuedAt: string } | null;
}

/** Guías IFL (con remitente y destinatario, no anuladas) que viajan en los PKG de un despacho: su tracking es PKG{n}. */
export async function getDispatchGuideRows(dispatchId: string, tenantId: string, pkgNumbers: number[]): Promise<DispatchGuideRow[]> {
  const refs = dispatchPkgRefs(pkgNumbers);
  if (refs.length === 0) return [];
  const guides = await prisma.guide.findMany({
    where: { tenantId, series: 'IFL', status: { not: 'VOIDED' }, refCode: { in: refs } },
    include: { shipper: true, consignee: true, invoice: true },
    orderBy: { number: 'asc' },
    take: 500,
  });
  return guides.map((g) => ({
    guideId: g.id,
    code: g.code,
    pkgRef: g.refCode,
    shipperName: g.shipper?.name ?? '—',
    consigneeName: g.consignee?.name ?? '—',
    defaults: defaultInvoiceValues({
      shipper: g.shipper,
      consignee: g.consignee,
      contents: g.contents,
      declaredValue: g.declaredValue,
      itemCount: g.itemCount,
    }),
    invoice: g.invoice
      ? { id: g.invoice.id, values: invoiceToFormValues(g.invoice), issuedAt: g.invoice.issuedAt.toISOString() }
      : null,
  }));
}

type InvoiceSelector = { ids: string[] } | { dispatchId: string };

/**
 * Facturas listas para imprimir, por ids o de todo un despacho, en el orden del número de guía.
 * Las de una guía anulada o de un destino sin bodega configurada se omiten.
 */
export async function getInvoiceViews(selector: InvoiceSelector): Promise<{ views: InvoiceView[]; label: string; skipped: number }> {
  const tenantId = await getTenantId();
  const rows = await prisma.dispatchInvoice.findMany({
    where: { tenantId, ...('ids' in selector ? { id: { in: selector.ids } } : { dispatchId: selector.dispatchId }) },
    include: { dispatch: { select: { number: true, country: true } }, guide: { select: { number: true, status: true } } },
    orderBy: { guide: { number: 'asc' } },
    take: 300,
  });

  const views: InvoiceView[] = [];
  let skipped = 0;
  for (const r of rows) {
    const warehouse = warehouseFor(r.dispatch.country);
    if (!warehouse || r.guide.status === 'VOIDED') {
      skipped++;
      continue;
    }
    views.push({
      id: r.id,
      guideCode: r.guideCode,
      pkgRef: r.pkgRef,
      fileName: invoiceFileName(r.guideCode, r.pkgRef),
      warehouse,
      shipperName: r.shipperName,
      shipperId: r.shipperId,
      shipperAddress: r.shipperAddress,
      shipperPhone: r.shipperPhone,
      consigneeName: r.consigneeName,
      consigneeId: r.consigneeId,
      consigneeAddress: r.consigneeAddress,
      consigneePhone: r.consigneePhone,
      contents: r.contents,
      declaredValue: r.declaredValue,
      itemCount: r.itemCount,
      notes: r.notes,
    });
  }
  const label = views.length === 1 ? views[0].fileName : rows[0] ? `Facturas DSP${String(rows[0].dispatch.number).padStart(3, '0')}` : 'Facturas';
  return { views, label, skipped };
}
