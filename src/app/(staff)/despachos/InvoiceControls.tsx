'use client';

import { useState, useSyncExternalStore, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Modal from '@/components/Modal';
import { toast } from '@/components/ui/Toast';
import { ToneBadge } from '@/components/ui/kit';
import { createMissingInvoices, saveDispatchInvoice } from '@/app/actions/invoices';
import type { DispatchWarehouse } from '@/config/site';
import type { InvoiceFormValues } from '@/lib/domain/invoices';
import type { DispatchGuideRow } from '@/lib/invoices';

const printHref = (invoiceId: string) => `/imprimir/facturas?ids=${encodeURIComponent(invoiceId)}`;

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="input-container" style={wide ? { gridColumn: '1 / -1' } : undefined}>
      <label>{label}</label>
      {children}
    </div>
  );
}

const subscribeNever = () => () => {};

const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 };

/**
 * Botón que abre el formulario de la factura de una guía del despacho. Los campos llegan precargados
 * (con los datos del sistema, o los ya guardados si la guía tiene factura) y se pueden editar.
 */
export function InvoiceEditorButton({
  dispatchId,
  rows,
  initialGuideId,
  warehouse,
  label,
  className = 'btn btn-secondary',
  disabled,
  defaultOpen,
}: {
  dispatchId: string;
  rows: DispatchGuideRow[];
  /** Guía que se abre primero; si no, la primera sin factura. */
  initialGuideId?: string;
  warehouse: DispatchWarehouse;
  label: string;
  className?: string;
  disabled?: boolean;
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const first = rows.find((r) => r.guideId === initialGuideId) ?? rows.find((r) => !r.invoice) ?? rows[0];
  // Abrir al cargar (desde "Crear factura" de la lista) solo ocurre en el navegador: el modal no existe en el servidor,
  // y abrirlo en el primer render rompería la hidratación. Una vez que la persona abre o cierra, manda su decisión.
  const isClient = useSyncExternalStore(subscribeNever, () => true, () => false);
  const [manualOpen, setOpen] = useState<boolean | null>(null);
  const open = manualOpen ?? (Boolean(defaultOpen) && isClient && rows.length > 0);
  const [guideId, setGuideId] = useState(first?.guideId ?? '');
  const [values, setValues] = useState<InvoiceFormValues | null>(first ? (first.invoice?.values ?? first.defaults) : null);
  const [pending, startTransition] = useTransition();

  const row = rows.find((r) => r.guideId === guideId);
  const set = (key: keyof InvoiceFormValues) => (e: { target: { value: string } }) =>
    setValues((v) => (v ? { ...v, [key]: e.target.value } : v));

  function pick(id: string) {
    const r = rows.find((x) => x.guideId === id);
    setGuideId(id);
    setValues(r ? (r.invoice?.values ?? r.defaults) : null);
  }

  function openModal() {
    // Cada vez que se abre se vuelve a leer lo guardado (el servidor pudo refrescar los datos).
    pick(first?.guideId ?? '');
    setOpen(true);
  }

  function save(andPrint: boolean) {
    if (!row || !values) return;
    // La pestaña se abre ya, dentro del clic, para que el bloqueador de ventanas no la detenga.
    const tab = andPrint ? window.open('', '_blank') : null;
    startTransition(async () => {
      const res = await saveDispatchInvoice(dispatchId, row.guideId, values);
      if (!res.ok) {
        tab?.close();
        return toast(res.error, 'error');
      }
      toast(res.created ? `Factura de ${row.code} creada` : `Factura de ${row.code} actualizada`, 'success');
      if (tab) tab.location.href = printHref(res.invoiceId);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" className={className} onClick={openModal} disabled={disabled || rows.length === 0}>
        {label}
      </button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title={row?.invoice ? 'Editar factura' : 'Crear factura'}>
        {row && values && (
          <div className="stack">
            <p className="muted small">
              Documento de envío para aduana, sin logos. Los datos vienen del sistema (guía, remitente y destinatario) y puedes corregirlos aquí sin cambiar la guía.
            </p>

            {rows.length > 1 ? (
              <Field label="Guía">
                <select className="input-field" value={guideId} onChange={(e) => pick(e.target.value)} disabled={pending}>
                  {rows.map((r) => (
                    <option key={r.guideId} value={r.guideId}>
                      {r.code}{r.pkgRef ? ` · ${r.pkgRef}` : ''} · {r.consigneeName}{r.invoice ? ' (con factura)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <p className="small"><strong className="mono">{row.code}</strong>{row.pkgRef ? <span className="muted"> · viaja en {row.pkgRef}</span> : null}</p>
            )}

            <div className="muted small" style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: '10px 14px' }}>
              <strong>Bodega (fija para este destino):</strong> {warehouse.name} — {warehouse.lines.join(' · ')}
              <br />
              <strong>Número de guía:</strong> <span className="mono">{row.code}</span> (lo asigna el sistema)
            </div>

            <h3 className="panel-title" style={{ marginBottom: 0 }}>Remitente</h3>
            <div style={GRID}>
              <Field label="Nombre" wide><input className="input-field" value={values.shipperName} onChange={set('shipperName')} maxLength={120} /></Field>
              <Field label="Dirección" wide><input className="input-field" value={values.shipperAddress} onChange={set('shipperAddress')} maxLength={250} /></Field>
              <Field label="Identificación"><input className="input-field" value={values.shipperId} onChange={set('shipperId')} maxLength={60} /></Field>
              <Field label="Teléfono"><input className="input-field" value={values.shipperPhone} onChange={set('shipperPhone')} maxLength={40} /></Field>
            </div>

            <h3 className="panel-title" style={{ marginBottom: 0 }}>Beneficiario</h3>
            <div style={GRID}>
              <Field label="Nombre" wide><input className="input-field" value={values.consigneeName} onChange={set('consigneeName')} maxLength={120} /></Field>
              <Field label="Dirección" wide><input className="input-field" value={values.consigneeAddress} onChange={set('consigneeAddress')} maxLength={250} /></Field>
              <Field label="Identificación"><input className="input-field" value={values.consigneeId} onChange={set('consigneeId')} maxLength={60} /></Field>
              <Field label="Teléfono"><input className="input-field" value={values.consigneePhone} onChange={set('consigneePhone')} maxLength={40} /></Field>
            </div>

            <h3 className="panel-title" style={{ marginBottom: 0 }}>Contenido</h3>
            <div style={GRID}>
              <Field label="Contenido" wide><textarea className="input-field" rows={2} value={values.contents} onChange={set('contents')} maxLength={300} /></Field>
              <Field label="Valor comercial del contenido (USD)"><input className="input-field" inputMode="decimal" value={values.declaredValue} onChange={set('declaredValue')} /></Field>
              <Field label="Cantidad de unidades físicas"><input className="input-field" inputMode="numeric" value={values.itemCount} onChange={set('itemCount')} /></Field>
              <Field label="Nota (opcional, se imprime al final)" wide><input className="input-field" value={values.notes} onChange={set('notes')} maxLength={300} /></Field>
            </div>

            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => setValues(row.defaults)} title="Vuelve a cargar los datos de la guía, el remitente y el destinatario">
                Restablecer con los datos del sistema
              </button>
              <div className="row">
                <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)} disabled={pending}>Cancelar</button>
                <button type="button" className="btn btn-secondary" onClick={() => save(true)} disabled={pending}>
                  {pending ? '⏳…' : 'Guardar e imprimir'}
                </button>
                <button type="button" className="btn btn-mint" onClick={() => save(false)} disabled={pending}>
                  {pending ? '⏳…' : row.invoice ? 'Guardar cambios' : 'Crear factura'}
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

/** Crea de una vez las facturas que faltan con los datos del sistema. */
function CreateMissingButton({ dispatchId, missing }: { dispatchId: string; missing: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-secondary"
      disabled={pending || missing === 0}
      onClick={() =>
        startTransition(async () => {
          const res = await createMissingInvoices(dispatchId);
          if (!res.ok) return toast(res.error, 'error');
          if (res.incomplete.length) toast(`Faltan datos en ${res.incomplete.join(', ')}: ábrelas con “Crear factura” y complétalas.`, 'error');
          if (res.created) toast(`${res.created} factura(s) creada(s) con los datos del sistema`, 'success');
          router.refresh();
        })
      }
    >
      {pending ? '⏳…' : `Crear las que faltan (${missing})`}
    </button>
  );
}

/** Lista de las guías del despacho con el estado de su factura y las acciones. */
export function InvoicesPanelBody({
  dispatchId,
  rows,
  warehouse,
  disabled,
}: {
  dispatchId: string;
  rows: DispatchGuideRow[];
  warehouse: DispatchWarehouse;
  disabled: boolean;
}) {
  const done = rows.filter((r) => r.invoice).length;
  const missing = rows.length - done;
  return (
    <div className="stack">
      {rows.length === 0 ? (
        <p className="muted small">
          Este despacho todavía no tiene guías de envío. La factura es por guía: crea en Guías los envíos con tracking <span className="mono">PKG</span> de las cajas de este despacho y aparecerán aquí.
        </p>
      ) : (
        <>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {done > 0 && (
              <Link href={`/imprimir/facturas?dispatch=${encodeURIComponent(dispatchId)}`} target="_blank" className="btn btn-secondary">
                🖨️ Imprimir todas ({done})
              </Link>
            )}
            {!disabled && <CreateMissingButton dispatchId={dispatchId} missing={missing} />}
          </div>
          <div className="table-container">
            <table className="data-table compact">
              <thead><tr><th>GUÍA</th><th>PKG</th><th>REMITENTE</th><th>BENEFICIARIO</th><th>FACTURA</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.guideId}>
                    <td className="mono strong">{r.code}</td>
                    <td className="mono">{r.pkgRef ?? '—'}</td>
                    <td>{r.shipperName}</td>
                    <td>{r.consigneeName}</td>
                    <td>{r.invoice ? <ToneBadge tone="success" small>Creada</ToneBadge> : <ToneBadge tone="warning" small>Sin factura</ToneBadge>}</td>
                    <td>
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        {r.invoice && <Link href={printHref(r.invoice.id)} target="_blank" className="btn btn-secondary btn-sm">Imprimir / PDF</Link>}
                        <InvoiceEditorButton
                          dispatchId={dispatchId}
                          rows={rows}
                          initialGuideId={r.guideId}
                          warehouse={warehouse}
                          label={r.invoice ? 'Editar' : 'Crear factura'}
                          className={r.invoice ? 'btn btn-ghost btn-sm' : 'btn btn-sm'}
                          disabled={disabled}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
