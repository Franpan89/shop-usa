'use server';

import { safe } from '@/lib/action';
import { getCurrentUser } from '@/lib/auth';
import { createUploadTarget, removeProductPhotos, type UploadKind } from '@/lib/storage';

/**
 * Prepara una subida directa a Supabase Storage (el archivo viaja del navegador al bucket,
 * sin pasar por el límite de tamaño de las Server Actions).
 * - Fotos de producto: solo personal de Shop USA.
 * - Recibos de gastos: solo personal de Shop USA.
 * - Comprobantes de pago: personal o el propio cliente desde su portal.
 */
export const requestUpload = safe(async function requestUpload(kind: UploadKind, ext: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Sesión expirada');
  if (kind !== 'proof' && user.kind !== 'staff') throw new Error('No autorizado');
  return createUploadTarget(kind, ext);
});

/**
 * Borra una foto de producto que se subió pero no llegó a guardarse (el personal la quitó o la
 * cambió antes de guardar). Si algún producto ya la usa, no se toca.
 */
export const discardUploadedPhoto = safe(async function discardUploadedPhoto(url: string) {
  const user = await getCurrentUser();
  if (!user || user.kind !== 'staff') throw new Error('No autorizado');
  await removeProductPhotos([url]);
});
