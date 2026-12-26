import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // Rutas de diagnóstico: solo en local. En producción gastaban las claves de cualquiera que las abriera
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/api/debug") || pathname.startsWith("/api/test-env")) {
    return process.env.NODE_ENV === "production"
      ? new NextResponse(null, { status: 404 })
      : NextResponse.next();
  }
  return updateSession(request);
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/login",
    "/onboarding/:path*",
    "/api/debug/:path*",
    "/api/test-env",
  ],
};
