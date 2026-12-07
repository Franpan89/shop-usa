'use client';

import { useRouter } from 'next/navigation';
import ActionButton from '@/components/ui/ActionButton';
import { toast } from '@/components/ui/Toast';
import { authorizeCourtesy, cancelOrder, removeOrderProduct, revokeCourtesy } from '@/app/actions/orders';
import { markProductsPurchased, undoProductPurchased } from '@/app/actions/purchasing';

const usd = (n: number) => `$${n.toFixed(2)}`;

/**
 * Quita un producto del pedido (p. ej. ya no hay stock). El texto de confirmación llega calculado
 * desde el servidor con el nuevo total y lo que se le devolvería al cliente.
 */
export function RemoveProductButton({ productId, productName, confirm }: { productId: string; productName: string; confirm: string }) {
  const router = useRouter();
  return (
    <ActionButton
      className="btn btn-ghost btn-sm"
      title={`Eliminar "${productName}" del pedido`}
      confirm={confirm}
      confirmLabel="Eliminar producto"
      prompt={{ label: 'Motivo', defaultValue: 'Sin stock', placeholder: 'Sin stock, el cliente ya no lo quiere…' }}
      action={async (reason) => {
        const res = await removeOrderProduct(productId, reason);
        if (res.ok) {
          toast(
            res.orderCancelled
              ? 'Era el último producto: el pedido quedó cancelado'
              : `Producto eliminado. Nuevo total del pedido: ${usd(res.total)}${res.creditReturned > 0 ? ` · ${usd(res.creditReturned)} quedan como saldo del cliente` : ''}`,
            'success',
          );
          router.refresh();
        }
        return res;
      }}
    >
      🗑️
    </ActionButton>
  );
}

export function CancelOrderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  return (
    <ActionButton
      className="btn btn-ghost btn-sm"
      success="Pedido cancelado"
      confirm="Se liberarán los pagos aplicados a este pedido."
      prompt={{ label: 'Motivo de la cancelación (opcional)' }}
      confirmLabel="Cancelar pedido"
      action={async (reason) => {
        const res = await cancelOrder(orderId, reason);
        if (res.ok) router.refresh();
        return res;
      }}
    >
      Cancelar pedido
    </ActionButton>
  );
}

/** Excepción al prepago: solo administradores (7.4). */
export function CourtesyButton({ orderId, authorized }: { orderId: string; authorized: boolean }) {
  return authorized ? (
    <ActionButton className="btn btn-ghost btn-sm" confirm="¿Quitar la autorización de compra a crédito?" success="Autorización retirada" action={() => revokeCourtesy(orderId)}>
      Quitar autorización
    </ActionButton>
  ) : (
    <ActionButton
      className="btn btn-secondary btn-sm"
      confirm="Autorizar la compra SIN pago completo. El valor pendiente quedará como cargo en la cuenta del cliente. ¿Continuar?"
      success="Compra autorizada a crédito"
      action={() => authorizeCourtesy(orderId)}
    >
      🤝 Autorizar compra a crédito
    </ActionButton>
  );
}

export function PurchaseButton({ productId, purchased }: { productId: string; purchased: boolean }) {
  return purchased ? (
    <ActionButton className="btn btn-ghost btn-sm" success="Compra deshecha" action={() => undoProductPurchased(productId)}>Deshacer</ActionButton>
  ) : (
    <ActionButton className="btn btn-sm" success="Marcado como comprado" action={() => markProductsPurchased([productId])}>🛍️ Comprado</ActionButton>
  );
}

export function PurchaseAllButton({ productIds }: { productIds: string[] }) {
  return (
    <ActionButton className="btn btn-secondary btn-sm" success="Productos marcados como comprados" action={() => markProductsPurchased(productIds)}>
      Marcar los {productIds.length} listos como comprados
    </ActionButton>
  );
}
