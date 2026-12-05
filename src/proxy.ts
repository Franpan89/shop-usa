import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

// Exact-match public routes (the marketing site) — checked with === so '/' never
// accidentally matches every path via startsWith.
const PUBLIC_EXACT_PATHS = ['/', '/login', '/set-password', '/registro', '/olvide-contrasena'];
// Prefix-match public routes (auth handshake callbacks).
// /api/cron/* se protege con CRON_SECRET en el propio handler (Vercel Cron no tiene sesión);
// /api/square/webhook, con la firma HMAC de Square; /api/ghl/*, con GHL_API_KEY (GoHighLevel no tiene sesión).
const PUBLIC_PREFIX_PATHS = ['/auth/callback', '/auth/confirm', '/api/cron', '/api/square/webhook', '/api/ghl'];

export async function proxy(request: NextRequest) {
  const hostname = request.headers.get('host') || '';
  // La instancia demo no tiene sitio de marketing: su raíz es el acceso al sistema.
  const isAppDomain = hostname.startsWith('app.') || process.env.DEMO_MODE === 'true';

  // shopusaenvios.com serves the marketing site at '/'; app.shopusaenvios.com
  // serves this same deployment for the internal app, so its bare root isn't
  // the marketing page — send it to the login gate, which then routes
  // staff/portal/unauthenticated visitors appropriately.
  if (isAppDomain && request.nextUrl.pathname === '/') {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  const isPublic =
    PUBLIC_EXACT_PATHS.includes(request.nextUrl.pathname) ||
    PUBLIC_PREFIX_PATHS.some((p) => request.nextUrl.pathname.startsWith(p));

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  if (user && request.nextUrl.pathname === '/login') {
    const url = request.nextUrl.clone();
    // Staff land on /dashboard; requireStaff() bounces portal clients on to /portal.
    url.pathname = '/dashboard';
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
