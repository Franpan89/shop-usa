import { Fragment } from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import { ToneBadge, StatusBadge, money } from '@/components/ui/kit';
import type { StatementDocumentData, StatementInvoice, StatementPayment } from '@/lib/statement';
import IssuedAt from './IssuedAt';

/**
 * Fecha dd/mm/aaaa. Las fechas capturadas a mano (sin hora) se leen en UTC para no correrse un día;
 * las que traen hora (pagos con tarjeta) se muestran en la hora de Miami, donde opera el negocio.
 */
function docDate(d: Date | string | null | undefined): string {
  if (!d) return '—';
  const date = new Date(d);
  const dateOnly = date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0;
  return date.toLocaleDateString('es-EC', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: dateOnly ? 'UTC' : 'America/New_York',
  });
}

const lbs = (n: number) => `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} lb`;
const signed = (n: number) => (n < 0 ? `-${money(Math.abs(n))}` : money(n));
const hasBalance = (n: number) => n > 0.004;

interface Props {
  data: StatementDocumentData;
  /** Quién lo emite: "ShopUSA System" para el cliente, el nombre del usuario en el panel. */
  generatedBy: string;
}

export default function StatementDocument({ data, generatedBy }: Props) {
  const { client, summary } = data;
  const due = hasBalance(summary.pending);

  return (
    <article className="stmt">
      <header className="stmt-head">
        <BrandLogo height={64} />
        <h1 className="stmt-title">Estado de Cuenta</h1>
        <ToneBadge tone={due ? 'warning' : summary.credit > 0.004 ? 'info' : 'success'}>
          {due ? `Saldo pendiente ${money(summary.pending)}` : summary.credit > 0.004 ? `Saldo a favor ${money(summary.credit)}` : 'Cuenta al día'}
        </ToneBadge>
      </header>

      <div className="stmt-boxes">
        <section className="stmt-box">
          <h2>Información del Cliente</h2>
          <dl className="stmt-kv">
            <dt>Cliente:</dt><dd>{client.name}</dd>
            <dt>Código:</dt><dd>{client.code}</dd>
            <dt>País:</dt><dd>{client.country}</dd>
            <dt>Ciudad:</dt><dd>{client.city}</dd>
            <dt>Teléfono:</dt><dd>{client.phone}</dd>
          </dl>
        </section>

        <section className="stmt-box">
          <h2>Resumen de Cuenta</h2>
          <dl className="stmt-kv">
            <dt>Total facturado:</dt><dd>{money(summary.charged)}</dd>
            <dt>Total pagado:</dt><dd className="money-ok">{money(summary.paid)}</dd>
            {summary.credits > 0.004 && (<><dt>Créditos otorgados:</dt><dd className="money-ok">{money(summary.credits)}</dd></>)}
            <dt>Saldo pendiente:</dt><dd className={due ? 'money-due strong' : 'strong'}>{money(summary.pending)}</dd>
            {summary.credit > 0.004 && (<><dt>Saldo a favor:</dt><dd className="money-ok">{money(summary.credit)}</dd></>)}
            {summary.pendingVerification > 0.004 && (
              <><dt>Por verificar:</dt><dd>{money(summary.pendingVerification)} <span className="stmt-sub">({summary.pendingVerificationCount} comprobante{summary.pendingVerificationCount === 1 ? '' : 's'}; aún no se descuentan)</span></dd></>
            )}
          </dl>
        </section>
      </div>

      <p className="stmt-how">
        <strong>Cómo leer este documento:</strong> cada compra o servicio es una <em>factura</em>. Tus pagos pertenecen a tu cuenta
        y se aplican automáticamente a la factura pendiente más antigua (o a la que indicaste al pagar). Abajo ves, factura por
        factura, qué incluye, cuánto se ha pagado, con cuáles pagos y cuánto falta.
      </p>

      <h2 className="stmt-h2">Detalle por factura</h2>
      {data.invoices.length === 0 ? (
        <p className="stmt-empty">Todavía no hay facturas en esta cuenta.</p>
      ) : (
        data.invoices.map((inv) => <InvoiceBlock key={inv.id} inv={inv} />)
      )}
      {summary.cancelledInvoices > 0 && (
        <p className="stmt-sub">Hay {summary.cancelledInvoices} factura{summary.cancelledInvoices === 1 ? '' : 's'} anulada{summary.cancelledInvoices === 1 ? '' : 's'}; no suman al saldo y aparecen en los movimientos.</p>
      )}

      <h2 className="stmt-h2">Historial de Pagos</h2>
      <PaymentsTable payments={data.payments} summary={summary} />

      <h2 className="stmt-h2">Movimientos de la cuenta</h2>
      <p className="stmt-sub">En orden cronológico, con el saldo después de cada movimiento. Positivo = debes · negativo = saldo a favor.</p>
      {data.movements.length === 0 ? (
        <p className="stmt-empty">Todavía no hay movimientos.</p>
      ) : (
        <div className="stmt-scroll">
          <table className="stmt-table">
            <thead>
              <tr><th>Fecha</th><th>Movimiento</th><th>Referencia</th><th className="r">Cargo</th><th className="r">Pago / crédito</th><th className="r">Saldo</th></tr>
            </thead>
            <tbody>
              {data.movements.map((r) => (
                <tr key={r.key} className={r.informational ? 'dim' : undefined}>
                  <td className="nw">{docDate(r.date)}</td>
                  <td>
                    {r.href ? <Link href={r.href} className="link">{r.description}</Link> : r.description}
                    {r.statusLabel && !['Aprobado', 'Pendiente', 'Pagada', 'Parcial'].includes(r.statusLabel) && <span className="stmt-sub"> · {r.statusLabel}</span>}
                  </td>
                  <td className="mono">{r.reference ?? '—'}</td>
                  <td className="r">{r.charge > 0 ? money(r.charge) : '—'}</td>
                  <td className="r">{r.credit > 0 ? money(r.credit) : '—'}</td>
                  <td className="r strong">
                    {r.informational ? '' : money(Math.abs(r.balance))}
                    {!r.informational && r.balance < -0.004 ? ' a favor' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="total"><td colSpan={5} className="r">{due ? 'Saldo Pendiente' : summary.credit > 0.004 ? 'Saldo a Favor' : 'Saldo'}</td><td className={`r ${due ? 'money-due' : 'money-ok'}`}>{money(due ? summary.pending : summary.credit)}</td></tr>
            </tfoot>
          </table>
        </div>
      )}

      {data.paymentInstructions && (
        <section className="stmt-pay">
          <h2>Información de Pago</h2>
          <p className="stmt-pay-text">{data.paymentInstructions}</p>
          <p className="stmt-pay-text strong">Recuerda enviar tu comprobante de pago.</p>
        </section>
      )}

      <footer className="stmt-foot">
        <strong>Fecha de Emisión:</strong> <IssuedAt iso={data.issuedAt.toISOString()} /> | <strong>Generado por:</strong> {generatedBy}
      </footer>
    </article>
  );
}

function InvoiceBlock({ inv }: { inv: StatementInvoice }) {
  const o = inv.order;
  const productsSum = inv.lines.filter((l) => l.kind === 'PRODUCTS').reduce((s, l) => s + l.amount, 0);
  const taxSum = inv.lines.filter((l) => l.kind === 'TAX').reduce((s, l) => s + l.amount, 0);

  return (
    <section className="stmt-inv">
      <div className="stmt-inv-head">
        <div>
          <div className="stmt-inv-title">
            <span className="mono">{inv.code}</span> · {o ? `Pedido ${o.code} — ${o.typeLabel}` : inv.description}
          </div>
          <div className="stmt-sub">
            {inv.typeLabel} · emitida el {docDate(inv.issueDate)}
            {o && <> · pedido del {docDate(o.date)} · <Link href={o.href} className="link">ver pedido</Link></>}
          </div>
        </div>
        <StatusBadge meta={inv.statusMeta} />
      </div>

      <div className="stmt-money">
        <div><span>Total</span><strong>{money(inv.total)}</strong></div>
        <div><span>Pagado</span><strong className="money-ok">{money(inv.paid)}</strong></div>
        <div><span>Saldo pendiente</span><strong className={hasBalance(inv.balance) ? 'money-due' : 'money-ok'}>{money(inv.balance)}</strong></div>
      </div>

      <div className="stmt-scroll">
        {o ? (
          <table className="stmt-table">
            <thead>
              <tr><th>Descripción</th><th>Estado</th><th className="r">Subtotal</th><th className="r">Tax {o.taxRatePercent}%</th><th className="r">Total</th></tr>
            </thead>
            <tbody>
              {o.products.map((p, idx) => (
                <tr key={idx} className={p.cancelled ? 'dim' : undefined}>
                  <td>
                    {p.quantity > 1 ? `${p.name} (x${p.quantity} · ${money(p.unitPrice)} c/u)` : p.name}
                    {p.detail && <div className="stmt-sub">{p.detail}</div>}
                  </td>
                  <td>{p.statusLabel}</td>
                  <td className="r">{money(p.subtotal)}</td>
                  <td className="r">{money(p.tax)}</td>
                  <td className="r">{money(p.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <LineRows inv={inv} labelSpan={4} productsSum={productsSum} taxSum={taxSum} />
            </tfoot>
          </table>
        ) : (
          <table className="stmt-table">
            <thead><tr><th>Concepto</th><th className="r">Monto</th></tr></thead>
            <tbody>
              {inv.lines.map((l, idx) => (
                <tr key={idx}><td>{l.description}</td><td className="r">{signed(l.amount)}</td></tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="total"><td className="r">Total de la factura</td><td className="r">{money(inv.total)}</td></tr>
            </tfoot>
          </table>
        )}
      </div>

      {inv.shipping && inv.shipping.billableWeight != null && (
        <div className="stmt-ship">
          <div><span>Peso real</span><strong>{lbs(inv.shipping.realWeight)}</strong></div>
          <div><span>Peso facturable</span><strong>{lbs(inv.shipping.billableWeight)}</strong>{inv.shipping.unitLabel && <small>{inv.shipping.unitLabel}</small>}</div>
          {inv.shipping.pricePerLb != null && <div><span>Tarifa{inv.shipping.categoryName ? ` · ${inv.shipping.categoryName}` : ''}</span><strong>{money(inv.shipping.pricePerLb)} / lb</strong></div>}
          {inv.shipping.items.length > 0 && (
            <div className="wide"><span>Productos incluidos ({inv.shipping.items.length})</span><small>{inv.shipping.items.map((i) => (i.quantity > 1 ? `${i.name} (x${i.quantity})` : i.name)).join(' · ')}</small></div>
          )}
        </div>
      )}

      <h3 className="stmt-h3">Pagos aplicados a esta factura</h3>
      {inv.applications.length === 0 ? (
        <p className="stmt-sub">Ningún pago se ha aplicado todavía.</p>
      ) : (
        <div className="stmt-scroll">
          <table className="stmt-table">
            <thead><tr><th>Fecha</th><th>Método</th><th>Referencia</th><th className="r">Monto aplicado</th></tr></thead>
            <tbody>
              {inv.applications.map((a, idx) => (
                <tr key={idx}>
                  <td className="nw">{docDate(a.date)}</td>
                  <td>{a.methodLabel}{a.note ? <span className="stmt-sub"> · {a.note}</span> : null}</td>
                  <td className="mono">{a.reference ?? '—'}</td>
                  <td className="r">{money(a.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="total"><td colSpan={3} className="r">Total pagado</td><td className="r money-ok">{money(inv.paid)}</td></tr>
              <tr className="total"><td colSpan={3} className="r">Saldo pendiente</td><td className={`r ${hasBalance(inv.balance) ? 'money-due' : 'money-ok'}`}>{money(inv.balance)}</td></tr>
            </tfoot>
          </table>
        </div>
      )}

      <ul className="stmt-notes">
        {inv.notes.map((n, idx) => <li key={idx}>{n}</li>)}
      </ul>
    </section>
  );
}

/** Subtotal, impuestos, tasa de servicio, extras y descuentos: lo mismo que ve el cliente al pedir. */
function LineRows({ inv, labelSpan, productsSum, taxSum }: { inv: StatementInvoice; labelSpan: number; productsSum: number; taxSum: number }) {
  const showSubtotalPlusTax = productsSum > 0 && taxSum > 0;
  return (
    <>
      {inv.lines.map((l, idx) => (
        <Fragment key={idx}>
          <tr>
            <td colSpan={labelSpan} className="r strong">{l.kind === 'PRODUCTS' ? 'Subtotal' : l.description}</td>
            <td className="r strong">{signed(l.amount)}</td>
          </tr>
          {l.kind === 'TAX' && showSubtotalPlusTax && (
            <tr>
              <td colSpan={labelSpan} className="r strong">Subtotal + Impuestos</td>
              <td className="r strong">{money(productsSum + taxSum)}</td>
            </tr>
          )}
        </Fragment>
      ))}
      <tr className="total">
        <td colSpan={labelSpan} className="r">Total de la factura</td>
        <td className="r">{money(inv.total)}</td>
      </tr>
    </>
  );
}

function PaymentsTable({ payments, summary }: { payments: StatementPayment[]; summary: StatementDocumentData['summary'] }) {
  if (payments.length === 0) return <p className="stmt-empty">Todavía no se han registrado pagos.</p>;
  const due = hasBalance(summary.pending);
  return (
    <div className="stmt-scroll">
      <table className="stmt-table">
        <thead>
          <tr><th>Fecha</th><th>Detalle del pago</th><th>Estado</th><th className="r">Monto</th></tr>
        </thead>
        <tbody>
          {payments.map((p) => {
            const counts = p.status === 'APPROVED';
            return (
              <tr key={p.id} className={counts ? undefined : 'dim'}>
                <td className="nw">{docDate(p.date)}</td>
                <td>
                  <div className="strong">
                    {p.kind === 'CREDIT_ADJUSTMENT' ? 'Crédito a favor' : p.methodLabel}
                    {p.reference && <span className="mono stmt-sub"> · ref. {p.reference}</span>}
                  </div>
                  {p.note && <div className="stmt-sub">{p.note}</div>}
                  <div className="stmt-sub">
                    {p.fromClient ? 'Registrado por el cliente' : 'Registrado por el equipo'}
                    {p.targetCode && ` · indicado para ${p.targetCode}`}
                  </div>
                  {counts && p.applications.length > 0 && (
                    <ul className="stmt-apps">
                      {p.applications.map((a, idx) => (
                        <li key={idx}><span>Aplicado a <span className="mono">{a.invoiceCode}</span> · {a.concept}</span><span>{money(a.amount)}</span></li>
                      ))}
                      {p.unapplied > 0.004 && <li><span>Quedó como saldo a favor</span><span>{money(p.unapplied)}</span></li>}
                    </ul>
                  )}
                  {counts && p.applications.length === 0 && <div className="stmt-sub">Aún sin aplicar: queda como saldo a favor ({money(p.unapplied)}).</div>}
                  {p.status === 'PENDING_VERIFICATION' && <div className="stmt-sub">Estamos verificando el comprobante; todavía no se descuenta del saldo.</div>}
                  {p.status === 'REJECTED' && <div className="stmt-sub">Rechazado{p.rejectionReason ? `: ${p.rejectionReason}` : ''}. No se descontó del saldo.</div>}
                  {p.status === 'VOIDED' && <div className="stmt-sub">Anulado. No cuenta para el saldo.</div>}
                </td>
                <td><StatusBadge meta={p.statusMeta} small /></td>
                <td className="r">{money(p.amount)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="total"><td colSpan={3} className="r">Total pagado</td><td className="r money-ok">{money(summary.paid)}</td></tr>
          {summary.credits > 0.004 && <tr className="total"><td colSpan={3} className="r">Créditos otorgados</td><td className="r money-ok">{money(summary.credits)}</td></tr>}
          <tr className="total"><td colSpan={3} className="r">Saldo pendiente</td><td className={`r ${due ? 'money-due' : 'money-ok'}`}>{money(summary.pending)}</td></tr>
        </tfoot>
      </table>
    </div>
  );
}
