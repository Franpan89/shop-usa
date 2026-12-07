import { notFound } from 'next/navigation';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { getStatementDocument } from '@/lib/statement';
import { SITE } from '@/config/site';
import { PageHeader } from '@/components/ui/kit';
import { RegisterPaymentModal } from '@/components/finance/FinanceModals';
import StatementDocument from '@/components/statement/StatementDocument';
import PrintButton from './PrintButton';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ id: string }>;
}

/**
 * Estado de cuenta del cliente en formato documento (7.5 / 7.15): datos del cliente, resumen,
 * detalle por factura (productos, tax, tasa, envío), pagos aplicados a cada una, historial de pagos
 * y datos para pagar. Lo que se imprime o se guarda como PDF es exactamente lo que se ve.
 */
export default async function EstadoDeCuentaPage({ params }: Props) {
  await requireStaff();
  const { id } = await params;

  const data = await getStatementDocument(prisma, id, { staffLinks: true });
  if (!data) notFound();

  const openInvoices = data.invoices.filter((i) => i.status === 'PENDING' || i.status === 'PARTIAL');

  return (
    <>
      <div className="no-print">
        <PageHeader
          back={{ href: `/clientes/${id}`, label: data.client.name }}
          title="Estado de cuenta"
          subtitle={`${data.client.name} · ${data.client.code}`}
          actions={
            <>
              <RegisterPaymentModal
                clientId={id}
                invoices={openInvoices.map((i) => ({ id: i.id, label: `${i.code} — ${i.description}`, balance: i.balance }))}
              />
              <PrintButton />
            </>
          }
        />
      </div>

      <StatementDocument data={data} generatedBy={`${SITE.brand} System`} />
    </>
  );
}
