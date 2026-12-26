'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Modal from '@/components/Modal';
import ClientPicker, { type PickableClient } from '@/components/ui/ClientPicker';
import { toast } from '@/components/ui/Toast';
import { reassignProductsClient } from '@/app/actions/logistics';
import type { DeconItem } from './DeconControls';

/** "Estos productos no son de esta persona": elige el dueño correcto y pasa los cobros. */
export default function ReassignModal({ items, fromName, clients, onClose }: {
  items: DeconItem[];
  fromName: string;
  clients: PickableClient[];
  onClose: (moved: boolean) => void;
}) {
  const router = useRouter();
  const [clientId, setClientId] = useState('');
  const [weight, setWeight] = useState('');
  const [pending, startTransition] = useTransition();

  // El peso solo se pregunta si del envío se va una parte; si se va todo, viaja todo el peso.
  const partial = items
    .map((i) => i.shipment)
    .find((s) => s && items.filter((i) => i.shipment?.id === s.id).length < s.items);

  function save() {
    startTransition(async () => {
      const res = await reassignProductsClient(items.map((i) => i.id), clientId, partial ? Number(weight.replace(',', '.')) : null);
      if (!res.ok) return toast(res.error, 'error');
      toast(`${items.length} producto(s) pasaron a ${res.clientName}`, 'success');
      onClose(true);
      router.refresh();
    });
  }

  return (
    <Modal isOpen onClose={() => onClose(false)} title="Cambiar cliente">
      <div className="stack" style={{ minHeight: 380 }}>
        <p>
          {items.length === 1 ? <><strong>{items[0].name}</strong> no es de </> : <><strong>{items.length} productos</strong> no son de </>}
          <strong>{fromName}</strong>. ¿De quién {items.length === 1 ? 'es' : 'son'}?
        </p>
        <ClientPicker clients={clients} value={clientId} onChange={setClientId} label="Cliente correcto" autoFocus />
        {partial && (
          <div className="input-container">
            <label>Peso de {items.length === 1 ? 'este producto' : 'estos productos'} (lb) — el envío completo pesa {partial.weight.toFixed(2)} lb</label>
            <input className="input-field" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="Ej. 0.5" />
          </div>
        )}
        <p className="muted small">
          El envío y el costo de los productos pasan a la cuenta del nuevo cliente. Lo que {fromName} ya pagó por ellos queda como saldo a su favor.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={() => onClose(false)}>Cancelar</button>
          <button type="button" className="btn" disabled={pending || !clientId || (!!partial && !weight.trim())} onClick={save}>
            {pending ? '⏳…' : 'Cambiar cliente'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
