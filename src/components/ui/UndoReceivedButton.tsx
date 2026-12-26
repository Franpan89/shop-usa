'use client';

import ActionButton from './ActionButton';
import { undoProductArrived } from '@/app/actions/logistics';
import { undoProductReceived } from '@/app/actions/purchasing';

/** "Lo marqué como recibido por error". `at`: en bodega de USA o al llegar a destino. */
export default function UndoReceivedButton({ productId, name, at }: { productId: string; name: string; at: 'warehouse' | 'destination' }) {
  return (
    <ActionButton
      className="btn btn-ghost btn-sm"
      confirm={`¿Quitar "recibido" a "${name}"? Volverá a ${at === 'warehouse' ? 'la lista por recibir' : 'en tránsito'}.`}
      success="Ya no figura como recibido"
      action={() => (at === 'warehouse' ? undoProductReceived(productId) : undoProductArrived(productId))}
    >
      Desmarcar recibido
    </ActionButton>
  );
}
