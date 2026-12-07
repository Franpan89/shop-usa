/**
 * Fotos de productos en Supabase Storage (bucket público). El producto guarda la URL pública;
 * para borrar el archivo hay que volver de la URL a la ruta dentro del bucket.
 */
export const PRODUCT_PHOTO_BUCKET = 'product-photos';

const PUBLIC_PREFIX = `/storage/v1/object/public/${PRODUCT_PHOTO_BUCKET}/`;
/** Las subidas siempre usan `AAAA/<uuid>.<ext>` (ver createUploadTarget): nada más se borra. */
const PATH_PATTERN = /^\d{4}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,5}$/i;

/**
 * Ruta dentro del bucket a partir de la URL pública, o null si la URL no es de una foto
 * subida por la aplicación a ese bucket (URLs externas, otro proyecto de Supabase, otra ruta…).
 * `expectedOrigin` (p. ej. el de NEXT_PUBLIC_SUPABASE_URL) impide borrar archivos de otro host.
 */
export function productPhotoPath(url: string | null | undefined, expectedOrigin?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (expectedOrigin && parsed.origin !== new URL(expectedOrigin).origin) return null;
    if (!parsed.pathname.startsWith(PUBLIC_PREFIX)) return null;
    const path = decodeURIComponent(parsed.pathname.slice(PUBLIC_PREFIX.length));
    return PATH_PATTERN.test(path) ? path : null;
  } catch {
    return null;
  }
}

/** URLs que estaban antes y ya no están después (sin repetidos ni vacíos): sus archivos sobran. */
export function photosToDiscard(before: (string | null | undefined)[], after: (string | null | undefined)[]): string[] {
  const keep = new Set(after.filter((u): u is string => !!u));
  return Array.from(new Set(before.filter((u): u is string => !!u && !keep.has(u))));
}
