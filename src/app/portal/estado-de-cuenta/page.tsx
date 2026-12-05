import prisma from '@/lib/prisma';
import { requirePortalClient } from '@/lib/auth';
import { getStatementDocument } from '@/lib/statement';
import { getSettings } from '@/lib/tenant';
import { isSquareConfigured } from '@/lib/square';
import { SITE } from '@/config/site';
import { money } from '@/components/ui/kit';
import StatementDocument from '@/components/statement/StatementDocument';
import StatementPrintButton from '@/components/statement/StatementPrintButton';
import { CardReturn, PayActions } from '../PortalControls';

export const dynamic = 'force-dynamic';

/**
 * Todo lo que el cliente pregunta por WhatsApp: cuánto debo, cuánto he pagado, con qué pagos
 * y por qué (7.14 / 7.15). Arriba, el saldo y cómo pagar; abajo, el documento completo.
 */
export default async function PortalEstadoDeCuenta({ searchParams }: { searchParams: Promise<{ tarjeta?: string }> }) {
  const me = await requirePortalClient();
  const { tarjeta } = await searchParams;
  const settings = await getSettings();
  const data = await getStatementDocument(prisma, me.id);
  if (!data) return null;

  const { summary } = data;
  const open = data.invoices.filter((i) => i.status === 'PENDING' || i.status === 'PARTIAL');
  const due = summary.pending > 0.004;

  return (
    <div className="stack">
      {tarjeta && <CardReturn checkoutId={tarjeta} />}

      <section className="balance-card no-print">
        <span className="balance-label">{due ? 'Saldo pendiente' : summary.credit > 0.004 ? 'Saldo a favor' : 'Estás al día'}</span>
        <span className={`balance-amount ${due ? 'is-due' : 'is-ok'}`}>{money(due ? summary.pending : summary.credit)}</span>
        <span className="balance-hint">{due ? 'Elige cómo quieres pagar' : summary.credit > 0.004 ? 'Se aplica a tu próximo cargo' : 'No tienes pagos pendientes'}</span>
        <PayActions
          invoices={open.map((i) => ({ id: i.id, label: i.description, balance: i.balance }))}
          pendingTotal={due ? summary.pending : 0}
          instructions={settings.paymentInstructions}
          cardEnabled={isSquareConfigured()}
        />
        <div className="balance-stats">
          <div><span>A favor</span><strong>{money(summary.credit)}</strong></div>
          <div><span>Total pagado</span><strong>{money(summary.paid)}</strong></div>
        </div>
      </section>

      <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <StatementPrintButton />
      </div>

      <StatementDocument data={data} generatedBy={`${SITE.brand} System`} />
    </div>
  );
}
