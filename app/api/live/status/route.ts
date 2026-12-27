import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/app/api/parser/_auth";
import { liveStatus } from "@/lib/live/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Estado de las fuentes de precios. Solo dice si cada clave funciona, nunca su valor. */
export async function GET() {
  const auth = await getAuthenticatedUser();
  if (auth.response) return auth.response;
  return NextResponse.json(await liveStatus());
}
