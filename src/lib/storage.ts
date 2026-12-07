import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import prisma from '@/lib/prisma';
import { PRODUCT_PHOTO_BUCKET, productPhotoPath } from '@/lib/domain/photos';

/** Fotos de productos: bucket público (rutas con UUID, sin información sensible). */
export const PRODUCT_BUCKET = PRODUCT_PHOTO_BUCKET;
/** Comprobantes de pago: bucket privado, se leen con URLs firmadas de corta duración. */
export const PROOF_BUCKET = 'payment-proofs';
/** Recibos de gastos: bucket privado, solo el personal los ve (URLs firmadas). */
export const RECEIPT_BUCKET = 'expense-receipts';

export type UploadKind = 'product' | 'proof' | 'receipt';

const ensured = new Set<string>();

async function ensureBucket(name: string, isPublic: boolean) {
  if (ensured.has(name)) return;
  const admin = createAdminClient();
  const { error } = await admin.storage.createBucket(name, {
    public: isPublic,
    fileSizeLimit: 8 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  });
  // "already exists" no es un error para nosotros.
  if (error && !/already exists|duplicate/i.test(error.message)) {
    throw new Error(`No se pudo preparar el almacenamiento: ${error.message}`);
  }
  ensured.add(name);
}

const BUCKET_OF: Record<UploadKind, string> = { product: PRODUCT_BUCKET, proof: PROOF_BUCKET, receipt: RECEIPT_BUCKET };

export async function createUploadTarget(kind: UploadKind, ext: string) {
  const bucket = BUCKET_OF[kind];
  await ensureBucket(bucket, kind === 'product');
  const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 5) || 'jpg';
  const path = `${new Date().getFullYear()}/${crypto.randomUUID()}.${safeExt}`;

  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path);
  if (error || !data) throw new Error(`No se pudo preparar la subida: ${error?.message ?? 'sin respuesta'}`);

  return {
    bucket,
    path,
    token: data.token,
    publicUrl: kind === 'product' ? admin.storage.from(bucket).getPublicUrl(path).data.publicUrl : null,
  };
}

/** URL temporal para ver un comprobante (1 hora). */
export async function signedProofUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const admin = createAdminClient();
  const { data } = await admin.storage.from(PROOF_BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

/** Varios comprobantes de una vez (listados). */
export async function signedProofUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(paths.filter((p): p is string => !!p)));
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const admin = createAdminClient();
  const { data } = await admin.storage.from(PROOF_BUCKET).createSignedUrls(unique, 3600);
  for (const row of data ?? []) {
    if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  }
  return out;
}

/** URLs firmadas de los recibos de gastos (path → url). */
export async function signedReceiptUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(paths.filter((p): p is string => !!p)));
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const admin = createAdminClient();
  const { data } = await admin.storage.from(RECEIPT_BUCKET).createSignedUrls(unique, 3600);
  for (const row of data ?? []) {
    if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  }
  return out;
}

/**
 * Borra del Storage las fotos de producto que ya no usa ningún producto (se llama DESPUÉS de
 * guardar en la base: si falla, el producto ya quedó bien y solo sobra un archivo).
 * Solo toca archivos que subió la aplicación a su propio bucket y nunca uno que otro producto
 * siga mostrando. Usa el cliente de servicio (salta RLS): la autorización la hace quien llama
 * con requireStaff().
 */
export async function removeProductPhotos(urls: (string | null | undefined)[]): Promise<void> {
  const unique = Array.from(new Set(urls.filter((u): u is string => !!u)));
  if (unique.length === 0) return;
  try {
    const origin = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const stillUsed = new Set((await prisma.product.findMany({ where: { imageUrl: { in: unique } }, select: { imageUrl: true } })).map((p) => p.imageUrl));
    const paths = unique.filter((u) => !stillUsed.has(u)).map((u) => productPhotoPath(u, origin)).filter((p): p is string => !!p);
    if (paths.length === 0) return;
    const { error } = await createAdminClient().storage.from(PRODUCT_BUCKET).remove(paths);
    if (error) console.error('[storage] no se pudieron borrar fotos', error.message);
  } catch (error) {
    // Archivos huérfanos no afectan la operación.
    console.error('[storage] no se pudieron borrar fotos', error);
  }
}

/** Borra recibos del Storage. Es una limpieza: si falla, el gasto ya quedó bien guardado. */
export async function removeReceipts(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    await createAdminClient().storage.from(RECEIPT_BUCKET).remove(paths);
  } catch {
    // Archivos huérfanos no afectan la contabilidad.
  }
}
