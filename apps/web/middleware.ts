import { getSessionCookie } from 'better-auth/cookies';
import { type NextRequest, NextResponse } from 'next/server';

import { AUTH_COOKIE_PREFIX } from '@/constants/env';
import { Routes } from '@/constants/router';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === '/') {
    return Response.redirect(new URL(Routes.DASHBOARD, request.url));
  }

  if (pathname === '/auth') {
    return Response.redirect(new URL(Routes.SING_IN, request.url));
  }

  const hasSession = Boolean(getSessionCookie(request, { cookiePrefix: AUTH_COOKIE_PREFIX }));
  const isAuthRoute = pathname.startsWith('/auth');
  const isPublicAuthRoute = pathname.startsWith('/auth/error');

  if (!hasSession && !isAuthRoute) {
    return NextResponse.redirect(new URL(Routes.SING_IN, request.url));
  }

  if (hasSession && isAuthRoute && !isPublicAuthRoute) {
    return NextResponse.redirect(new URL(Routes.DASHBOARD, request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * Feel free to modify this pattern to include more paths.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
