import 'server-only';
import { headers } from 'next/headers';

const isLocal = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url);

/**
 * URL pública de la app, para enlaces que salen del sistema (p. ej. el regreso desde Square).
 * Prioridad: NEXT_PUBLIC_SITE_URL si es una dirección real → el dominio con el que entró la
 * petición actual → NEXT_PUBLIC_SITE_URL local → localhost. Así, si en producción falta la variable
 * (o quedó apuntando a localhost), el cliente igual vuelve a la app y no a una página inexistente.
 */
export async function getSiteUrl(): Promise<string> {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
  if (configured && !isLocal(configured)) return configured;

  try {
    const h = await headers();
    const host = h.get('x-forwarded-host') ?? h.get('host');
    if (host) {
      const proto = h.get('x-forwarded-proto') ?? (isLocal(`http://${host}`) ? 'http' : 'https');
      return `${proto}://${host}`;
    }
  } catch {
    // fuera de una petición (scripts): se usa la configuración
  }
  return configured || 'http://localhost:3000';
}
