import { cache } from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { requireStaff } from '@/lib/auth';
import { getInvoiceViews } from '@/lib/invoices';
import InvoiceDocument from '@/components/invoices/InvoiceDocument';
import PrintInvoicesButton from './PrintInvoicesButton';

export const dynamic = 'force-dynamic';

const MAX_INVOICES = 100;

type SearchParams = Promise<{ ids?: string; dispatch?: string }>;

/** Una sola lectura por request, la use el título o la página. */
const load = cache(async (ids: string, dispatch: string) => {
  const wanted = Array.from(new Set(ids.split(',').map((s) => s.trim()).filter(Boolean))).slice(0, MAX_INVOICES);
  if (dispatch) return getInvoiceViews({ dispatchId: dispatch });
  if (wanted.length) return getInvoiceViews({ ids: wanted });
  return { views: [], label: 'Facturas', skipped: 0 };
});

/** El título es el nombre sugerido del PDF: IFLWH00102-PKG381 (una factura) o Facturas DSP012 (varias). */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  await requireStaff();
  const { ids, dispatch } = await searchParams;
  const { label } = await load(ids ?? '', dispatch ?? '');
  return { title: { absolute: label } };
}

/**
 * Facturas de envío, una hoja carta cada una, fuera del layout del panel para que al imprimir no salga el menú.
 * ?ids=a,b (facturas) · ?dispatch=ID (todas las del despacho).
 */
export default async function PrintInvoicesPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff();
  const { ids, dispatch } = await searchParams;
  const { views, skipped } = await load(ids ?? '', dispatch ?? '');

  return (
    <>
      <style>{`
        @page { size: letter; margin: 0; }
        html, body { margin: 0; padding: 0; background: #e9ecec; }
        .sheet { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 16px 0 40px; }
        .sheet > section { box-shadow: 0 1px 6px rgba(0,0,0,.25); flex: none; }
        .bar { display: flex; gap: 12px; align-items: center; justify-content: center; flex-wrap: wrap; padding: 14px 16px 0; font-family: Arial, sans-serif; font-size: 14px; }
        .bar a { color: inherit; }
        @media print {
          html, body { background: #fff !important; }
          .bar { display: none !important; }
          .sheet { display: block; padding: 0; }
          .sheet > section { box-shadow: none; }
        }
      `}</style>

      <div className="bar">
        <Link href="/despachos">← Despachos</Link>
        <span>
          <strong>{views.length}</strong> factura(s) · hoja carta
          {skipped > 0 && ` · ${skipped} omitida(s) (guía anulada o destino sin bodega)`}
        </span>
        {views.length > 0 && <PrintInvoicesButton />}
      </div>

      {views.length === 0 ? (
        <p style={{ textAlign: 'center', fontFamily: 'Arial, sans-serif', padding: 40 }}>No hay facturas para imprimir.</p>
      ) : (
        <div className="sheet">
          {views.map((v) => (
            <InvoiceDocument key={v.id} invoice={v} />
          ))}
        </div>
      )}
    </>
  );
}
