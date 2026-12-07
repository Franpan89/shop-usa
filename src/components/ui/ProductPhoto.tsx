'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Thumb from './Thumb';
import ImageUploader from './ImageUploader';
import ActionButton from './ActionButton';
import { toast } from './Toast';
import { setProductPhoto } from '@/app/actions/purchasing';

interface ProductPhotoProps {
  productId: string;
  imageUrl: string | null;
  alt: string;
  /** Si la foto puede quitarse (antes de recibir el producto); reemplazarla siempre se puede. */
  canRemove: boolean;
  /** Avisa el nuevo valor para que una lista con estado propio lo refleje al instante. */
  onChanged?: (url: string | null) => void;
}

/**
 * Miniatura de un producto con edición de su foto: cambiarla (cámara o galería) o quitarla.
 * El archivo anterior se borra del Storage en el servidor.
 */
export default function ProductPhoto({ productId, imageUrl, alt, canRemove, onChanged }: ProductPhotoProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, startTransition] = useTransition();

  function replace(url: string | null) {
    if (!url) return;
    startTransition(async () => {
      const res = await setProductPhoto(productId, url);
      if (!res.ok) return toast(res.error, 'error');
      toast('Foto actualizada', 'success');
      onChanged?.(url);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <div className="stack-sm" style={{ alignItems: 'flex-start' }}>
      <div className="row" style={{ gap: 6 }}>
        <Thumb src={imageUrl} alt={alt} />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen((v) => !v)} aria-expanded={open} title="Editar foto">
          {open ? '✕' : '✏️'}
        </button>
      </div>
      {open && (
        <div className="stack-sm">
          {/* `key` reinicia la vista previa local cuando cambia la foto guardada. */}
          <ImageUploader key={imageUrl ?? 'sin-foto'} kind="product" compact canRemove={false} value={imageUrl} onChange={replace} />
          {saving && <span className="muted small">⏳ Guardando…</span>}
          {imageUrl && canRemove && (
            <ActionButton
              className="btn btn-ghost btn-sm"
              confirm="¿Quitar la foto de este producto? Se borra el archivo."
              confirmLabel="Quitar foto"
              success="Foto eliminada"
              onDone={() => {
                onChanged?.(null);
                setOpen(false);
                router.refresh();
              }}
              action={() => setProductPhoto(productId, null)}
            >
              🗑️ Quitar foto
            </ActionButton>
          )}
          {imageUrl && !canRemove && <span className="muted small">Ya fue recibido: la foto se puede cambiar, no quitar.</span>}
        </div>
      )}
    </div>
  );
}
