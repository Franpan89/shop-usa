'use client';

import ActionButton from '@/components/ui/ActionButton';
import { markProductsDelivered } from '@/app/actions/logistics';

/** Entrega autorizada a crédito: la deuda queda en la cuenta del cliente. Solo administradores. */
export function DeliverWithBalanceButton({ productIds, clientName, balance }: { productIds: string[]; clientName: string; balance: string }) {
  return (
    <ActionButton
      className="btn btn-secondary btn-sm"
      confirm={`${clientName} tiene un saldo pendiente de ${balance}.\n¿Entregar ${productIds.length} producto(s) de todas formas? El saldo seguirá pendiente de pago.`}
      confirmLabel="Entregar con saldo"
      success="Entregado · pendiente de pago"
      action={() => markProductsDelivered(productIds, { withBalance: true })}
    >
      Entregar, pendiente de pago
    </ActionButton>
  );
}

export function DeliverButton({ productIds, disabled }: { productIds: string[]; disabled: boolean }) {
  return (
    <ActionButton
      className="btn btn-success btn-sm"
      disabled={disabled}
      title={disabled ? 'Saldo pendiente: no entregar' : undefined}
      confirm={`¿Confirmas la entrega de ${productIds.length} producto(s)?`}
      success="Entrega registrada"
      action={() => markProductsDelivered(productIds)}
    >
      Marcar entregado
    </ActionButton>
  );
}
