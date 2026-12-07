import { invoiceAmount, type InvoiceView } from '@/lib/domain/invoices';
import styles from './InvoiceDocument.module.css';

/**
 * Factura de envío para aduana: una hoja carta por guía, sin logos.
 * Encabezado (bodega fija del destino | número de guía), REMITENTE | BENEFICIARIO, contenido, valor y unidades.
 */
export default function InvoiceDocument({ invoice: v }: { invoice: InvoiceView }) {
  return (
    <section className={styles.page} data-invoice={v.fileName}>
      <table className={styles.table}>
        <tbody>
          <tr className={styles.head}>
            <td className={styles.warehouse}>
              <div>{v.warehouse.name}</div>
              {v.warehouse.lines.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </td>
            <td>
              <div className={styles.guideLabel}>GUÍA:</div>
              <div className={styles.guideCode}>{v.guideCode}</div>
            </td>
          </tr>
          <tr className={styles.title}>
            <td>REMITENTE</td>
            <td>BENEFICIARIO</td>
          </tr>
          <tr className={styles.row}>
            <td>Nombre: {v.shipperName}</td>
            <td>Nombre: {v.consigneeName}</td>
          </tr>
          {(v.shipperId || v.consigneeId) && (
            <tr className={styles.row}>
              <td>{v.shipperId ? `Identificación: ${v.shipperId}` : ''}</td>
              <td>{v.consigneeId ? `Identificación: ${v.consigneeId}` : ''}</td>
            </tr>
          )}
          <tr className={styles.rowTall}>
            <td>Dirección: {v.shipperAddress ?? ''}</td>
            <td>Dirección: {v.consigneeAddress ?? ''}</td>
          </tr>
          <tr className={styles.row}>
            <td>Teléfono: {v.shipperPhone ?? ''}</td>
            <td>Teléfono: {v.consigneePhone ?? ''}</td>
          </tr>
          <tr className={styles.full}>
            <td colSpan={2}>CONTENIDO: {v.contents}</td>
          </tr>
          <tr className={styles.full}>
            <td colSpan={2}>EL VALOR COMERCIAL DEL CONTENIDO ES: {invoiceAmount(v.declaredValue)}</td>
          </tr>
          <tr className={styles.full}>
            <td colSpan={2}>CANTIDAD DE UNIDADES FÍSICAS: {v.itemCount}</td>
          </tr>
          {v.notes && (
            <tr className={styles.full}>
              <td colSpan={2}>NOTA: {v.notes}</td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
