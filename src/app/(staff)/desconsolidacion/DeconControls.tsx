'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Thumb from '@/components/ui/Thumb';
import ActionButton from '@/components/ui/ActionButton';
import { toast } from '@/components/ui/Toast';
import { confirmProductsArrived, receivePkgsAtDestination } from '@/app/actions/logistics';
import { setProductIssue } from '@/app/actions/purchasing';
import type { PickableClient } from '@/components/ui/ClientPicker';
import ReassignModal from './ReassignModal';
import UndoReceivedButton from '@/components/ui/UndoReceivedButton';

export function PkgSelector({ pkgs }: { pkgs: { id: string; code: string; units: number; status: string; country: string }[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();
  const toggle = (id: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="stack">
      <div className="row">
        {pkgs.map((p) => (
          <label key={p.id} className="group-card" style={{ padding: '12px 16px', cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center', margin: 0, borderColor: selected.has(p.id) ? 'var(--accent-color)' : undefined }}>
            <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} style={{ width: 18, height: 18, accentColor: 'var(--accent-color)' }} />
            <div>
              <div className="mono strong">{p.code}</div>
              <div className="muted small">{p.units} u. · {p.country}{p.status === 'AT_DESTINATION' ? ' · ya recibido' : ''}</div>
            </div>
          </label>
        ))}
      </div>
      <div>
        <button
          className="btn"
          disabled={pending || selected.size === 0}
          onClick={() =>
            startTransition(async () => {
              const res = await receivePkgsAtDestination(Array.from(selected));
              if (!res.ok) return toast(res.error, 'error');
              router.push(`/desconsolidacion?pkgs=${Array.from(selected).join(',')}`);
            })
          }
        >
          {pending ? '⏳…' : `Desconsolidar ${selected.size || ''} PKG recibido(s) →`}
        </button>
      </div>
    </div>
  );
}

export interface DeconItem {
  id: string;
  name: string;
  quantity: number;
  imageUrl: string | null;
  pkgCode: string;
  done: boolean;
  issueNote: string | null;
  delivered: boolean;
  shipment: { id: string; weight: number; items: number } | null;
}

export interface DeconGroup {
  clientId: string;
  clientName: string;
  clientCode: string;
  country: string;
  balance: number;
  authorized: boolean;
  items: DeconItem[];
}

/** Mercancía agrupada por cliente: una sola funda por persona aunque sus productos vengan en varios PKG (8.19). */
export function DeconList({ groups, clients }: { groups: DeconGroup[]; clients: PickableClient[] }) {
  const router = useRouter();
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();
  const [moving, setMoving] = useState<{ group: DeconGroup; items: DeconItem[] } | null>(null);
  const toggle = (id: string) => setChecked((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  /** Los marcados deben ser de una sola persona para poder cambiarles el cliente juntos. */
  function moveChecked() {
    const owners = groups.filter((g) => g.items.some((i) => checked.has(i.id)));
    if (owners.length !== 1) return toast('Marca productos de un solo cliente', 'error');
    setMoving({ group: owners[0], items: owners[0].items.filter((i) => checked.has(i.id)) });
  }

  function confirm(ids: string[]) {
    startTransition(async () => {
      const res = await confirmProductsArrived(ids);
      if (!res.ok) return toast(res.error, 'error');
      toast(`${ids.length} producto(s) confirmados — listos para retirar`, 'success');
      setChecked(new Set());
      router.refresh();
    });
  }

  return (
    <>
      {groups.map((g) => {
        const pendingItems = g.items.filter((i) => !i.done);
        const total = g.items.reduce((s, i) => s + i.quantity, 0);
        const movable = g.items.filter((i) => !i.delivered);
        return (
          <div key={g.clientId} className="group-card">
            <div className="group-head">
              <div className="row">
                <Link href={`/clientes/${g.clientId}`} className="strong" style={{ color: 'inherit', textDecoration: 'none' }}>{g.clientName}</Link>
                <span className="badge badge-accent mono badge-sm">{g.clientCode}</span>
                <span className="muted small">Total recibido para este cliente: <strong>{total} unidad(es)</strong></span>
              </div>
              <div className="row">
                <span className={`auth-pill ${g.authorized ? 'ok' : 'no'}`}>{g.authorized ? '🟢 Autorizado para entrega' : `🔴 No entregar · saldo $${g.balance.toFixed(2)}`}</span>
                {movable.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => setMoving({ group: g, items: movable })}>Cambiar cliente del envío</button>}
                {pendingItems.length > 0 && <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => confirm(pendingItems.map((i) => i.id))}>✓ Todo encontrado</button>}
              </div>
            </div>
            {g.items.map((i) => (
              <div key={i.id} className={`group-row${checked.has(i.id) ? ' selected' : ''}`} style={i.done ? { opacity: 0.6 } : undefined}>
                {i.done ? <span style={{ width: 18, textAlign: 'center' }}>✅</span> : <input type="checkbox" checked={checked.has(i.id)} onChange={() => toggle(i.id)} style={{ width: 18, height: 18, accentColor: 'var(--accent-color)' }} aria-label={i.name} />}
                <Thumb src={i.imageUrl} alt={i.name} />
                <div className="grow">
                  <div className="strong">{i.name}{i.quantity > 1 ? ` (x${i.quantity})` : ''}</div>
                  <div className="muted small">Debe estar en <span className="mono strong">{i.pkgCode}</span>{i.issueNote && <span style={{ color: 'var(--color-danger)' }}> · ⚠️ {i.issueNote}</span>}</div>
                </div>
                {!i.delivered && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMoving({ group: g, items: [i] })}>Cambiar cliente</button>
                )}
                {i.done && !i.delivered && <UndoReceivedButton productId={i.id} name={i.name} at="destination" />}
                {!i.done && (
                  <ActionButton
                    className="btn btn-ghost btn-sm"
                    confirm={`¿Qué pasó con "${i.name}"?`}
                    prompt={{ label: 'Nota del faltante', defaultValue: i.issueNote ?? `No se encontró en ${i.pkgCode}` }}
                    confirmLabel="Guardar"
                    success="Faltante registrado"
                    action={(note) => setProductIssue(i.id, note || null)}
                  >
                    Faltante
                  </ActionButton>
                )}
              </div>
            ))}
          </div>
        );
      })}
      {checked.size > 0 && (
        <div className="sticky-bar">
          <span><strong>{checked.size}</strong> producto(s) encontrados</span>
          <button className="btn btn-secondary btn-sm" disabled={pending} onClick={moveChecked}>Cambiar cliente</button>
          <button className="btn btn-sm" disabled={pending} onClick={() => confirm(Array.from(checked))}>{pending ? '⏳…' : 'Confirmar recibidos'}</button>
        </div>
      )}
      {moving && (
        <ReassignModal
          items={moving.items}
          fromName={moving.group.clientName}
          clients={clients.filter((c) => c.country === moving.group.country && c.id !== moving.group.clientId)}
          onClose={(moved) => { setMoving(null); if (moved) setChecked(new Set()); }}
        />
      )}
    </>
  );
}
