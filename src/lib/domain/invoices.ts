import type { IdKind } from '@prisma/client';
import { DISPATCH_WAREHOUSES, type DispatchWarehouse } from '../../config/site';
import { ID_KIND, PKG_PREFIX, guideRef, round2 } from './guides';

/**
 * Factura de envío de un despacho (documento para aduana): una por guía IFL que viaja en el despacho.
 * Reglas puras (bodega por país, valores precargados, validación, nombre del archivo): se prueban con `npm test`.
 */

/** Sin tildes ni mayúsculas: "Ecuador" = "ECUADOR" = "ecuador". */
const countryKey = (country: string) =>
  country.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Bodega fija del país de destino (hoy Ecuador → Serviexpress Logistics). Null si ese país no tiene una configurada. */
export function warehouseFor(country: string): DispatchWarehouse | null {
  return DISPATCH_WAREHOUSES[countryKey(country)] ?? null;
}

/** PKG381 de cada caja del despacho: las guías de envío viajan "dentro" de un PKG por su tracking impreso. */
export function dispatchPkgRefs(pkgNumbers: number[]): string[] {
  return pkgNumbers.map((n) => guideRef(PKG_PREFIX, n));
}

/** Los datos que lleva la factura y el usuario puede editar (todo menos el número de guía y la bodega). */
export interface InvoiceFields {
  shipperName: string;
  shipperId: string | null;
  shipperAddress: string | null;
  shipperPhone: string | null;
  consigneeName: string;
  consigneeId: string | null;
  consigneeAddress: string | null;
  consigneePhone: string | null;
  contents: string;
  declaredValue: number;
  itemCount: number;
  notes: string | null;
}

/** Lo mismo como llega de un formulario: sin validar. */
export interface InvoiceInput {
  shipperName?: string;
  shipperId?: string;
  shipperAddress?: string;
  shipperPhone?: string;
  consigneeName?: string;
  consigneeId?: string;
  consigneeAddress?: string;
  consigneePhone?: string;
  contents?: string;
  declaredValue?: number | string;
  itemCount?: number | string;
  notes?: string;
}

/** Valores del formulario: los precargados desde el sistema o los ya guardados (texto vacío = sin dato). */
export interface InvoiceFormValues {
  shipperName: string;
  shipperId: string;
  shipperAddress: string;
  shipperPhone: string;
  consigneeName: string;
  consigneeId: string;
  consigneeAddress: string;
  consigneePhone: string;
  contents: string;
  declaredValue: string;
  itemCount: string;
  notes: string;
}

export interface InvoiceSourceShipper {
  name: string;
  idKind: IdKind;
  idNumber: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  phone: string | null;
}

export interface InvoiceSourceConsignee {
  name: string;
  idKind: IdKind;
  idNumber: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  declaredAddress: string | null;
  deliveryAddress: string | null;
  phone: string | null;
}

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** "2121 S HIAWASSEE RD, ORLANDO, FLORIDA": junta lo que haya, sin vacíos ni repetidos. */
export function joinAddress(parts: (string | null | undefined)[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const t = clean(p);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out.join(', ');
}

/** "CÉDULA 0912345678" (sin número no hay línea). */
export function idLine(kind: IdKind, number: string | null | undefined): string {
  const n = clean(number);
  return n ? `${ID_KIND[kind]} ${n}` : '';
}

/**
 * Valores iniciales de la factura de una guía, tomados del sistema: remitente (Shipper) y beneficiario (Consignee)
 * con todos sus datos, y contenido, valor y unidades de la guía. Para aduana la dirección del beneficiario es la
 * declarada (la del manifiesto); si no hay, la de entrega.
 */
export function defaultInvoiceValues(src: {
  shipper: InvoiceSourceShipper | null;
  consignee: InvoiceSourceConsignee | null;
  contents: string | null;
  declaredValue: number | null;
  itemCount: number;
}): InvoiceFormValues {
  const s = src.shipper;
  const c = src.consignee;
  return {
    shipperName: clean(s?.name),
    shipperId: s ? idLine(s.idKind, s.idNumber) : '',
    shipperAddress: s ? joinAddress([s.address, s.city, s.state]) : '',
    shipperPhone: clean(s?.phone),
    consigneeName: clean(c?.name),
    consigneeId: c ? idLine(c.idKind, c.idNumber) : '',
    consigneeAddress: c ? joinAddress([c.declaredAddress ?? c.deliveryAddress, c.city, c.province, c.country?.toLocaleUpperCase('es')]) : '',
    consigneePhone: clean(c?.phone),
    contents: clean(src.contents),
    declaredValue: src.declaredValue != null && src.declaredValue > 0 ? String(round2(src.declaredValue)) : '',
    itemCount: String(src.itemCount > 0 ? src.itemCount : 1),
    notes: '',
  };
}

/** Pasa los datos guardados al formato del formulario. */
export function invoiceToFormValues(f: InvoiceFields): InvoiceFormValues {
  return {
    shipperName: f.shipperName,
    shipperId: f.shipperId ?? '',
    shipperAddress: f.shipperAddress ?? '',
    shipperPhone: f.shipperPhone ?? '',
    consigneeName: f.consigneeName,
    consigneeId: f.consigneeId ?? '',
    consigneeAddress: f.consigneeAddress ?? '',
    consigneePhone: f.consigneePhone ?? '',
    contents: f.contents,
    declaredValue: String(f.declaredValue),
    itemCount: String(f.itemCount),
    notes: f.notes ?? '',
  };
}

const toNumber = (v: unknown) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.').trim()));

/** Texto opcional con tope de largo: vacío = null. */
function optionalText(v: unknown, max: number, label: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const t = clean(v);
  if (t.length > max) return { ok: false, error: `${label} es demasiado largo (máximo ${max} caracteres)` };
  return { ok: true, value: t || null };
}

/** Valida y normaliza lo que se escribió en el formulario de la factura. */
export function normalizeInvoiceFields(input: InvoiceInput): { ok: true; value: InvoiceFields } | { ok: false; error: string } {
  const shipperName = clean(input.shipperName);
  if (!shipperName) return { ok: false, error: 'Escribe el nombre del remitente' };
  const consigneeName = clean(input.consigneeName);
  if (!consigneeName) return { ok: false, error: 'Escribe el nombre del beneficiario' };
  if (shipperName.length > 120 || consigneeName.length > 120) return { ok: false, error: 'El nombre es demasiado largo (máximo 120 caracteres)' };

  const contents = clean(input.contents);
  if (!contents) return { ok: false, error: 'Indica el contenido del envío' };
  if (contents.length > 300) return { ok: false, error: 'El contenido es demasiado largo (máximo 300 caracteres)' };

  const value = toNumber(input.declaredValue);
  if (!Number.isFinite(value) || value <= 0) return { ok: false, error: 'Indica el valor comercial del contenido en USD' };
  if (value > 99999) return { ok: false, error: 'El valor comercial es demasiado alto' };

  const itemCount = toNumber(input.itemCount ?? 1);
  if (!Number.isInteger(itemCount) || itemCount < 1 || itemCount > 999) return { ok: false, error: 'La cantidad de unidades físicas debe ser un entero de 1 a 999' };

  const shipperId = optionalText(input.shipperId, 60, 'La identificación del remitente');
  const shipperAddress = optionalText(input.shipperAddress, 250, 'La dirección del remitente');
  const shipperPhone = optionalText(input.shipperPhone, 40, 'El teléfono del remitente');
  const consigneeId = optionalText(input.consigneeId, 60, 'La identificación del beneficiario');
  const consigneeAddress = optionalText(input.consigneeAddress, 250, 'La dirección del beneficiario');
  const consigneePhone = optionalText(input.consigneePhone, 40, 'El teléfono del beneficiario');
  const notes = optionalText(input.notes, 300, 'La nota');
  for (const r of [shipperId, shipperAddress, shipperPhone, consigneeId, consigneeAddress, consigneePhone, notes]) {
    if (!r.ok) return { ok: false, error: r.error };
  }
  const val = (r: ReturnType<typeof optionalText>) => (r.ok ? r.value : null);

  return {
    ok: true,
    value: {
      shipperName,
      shipperId: val(shipperId),
      shipperAddress: val(shipperAddress),
      shipperPhone: val(shipperPhone),
      consigneeName,
      consigneeId: val(consigneeId),
      consigneeAddress: val(consigneeAddress),
      consigneePhone: val(consigneePhone),
      contents,
      declaredValue: round2(value),
      itemCount,
      notes: val(notes),
    },
  };
}

/** IFLWH00102-PKG381: nombre sugerido del PDF (código de guía + el PKG en que viaja). */
export function invoiceFileName(guideCode: string, pkgRef: string | null | undefined): string {
  const safe = (t: string) => t.replace(/[^A-Za-z0-9._-]/g, '');
  const ref = safe(pkgRef ?? '');
  return ref ? `${safe(guideCode)}-${ref}` : safe(guideCode);
}

/** "$ 240" (entero) o "$ 240.50": así se imprime el valor comercial. */
export function invoiceAmount(value: number): string {
  return `$ ${Number.isInteger(value) ? String(value) : value.toFixed(2)}`;
}

/** Todo lo que necesita el documento impreso, ya resuelto (serializable). */
export interface InvoiceView extends InvoiceFields {
  id: string;
  guideCode: string;
  pkgRef: string | null;
  fileName: string;
  warehouse: DispatchWarehouse;
}

/** De cuántas guías del despacho ya hay factura y cuáles faltan (en el orden dado). */
export function invoiceCoverage(guideIds: string[], invoicedGuideIds: Iterable<string>): { total: number; done: number; missing: string[] } {
  const have = new Set(invoicedGuideIds);
  const missing = guideIds.filter((id) => !have.has(id));
  return { total: guideIds.length, done: guideIds.length - missing.length, missing };
}
