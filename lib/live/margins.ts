import type { SupabaseClient } from "@supabase/supabase-js";
import type { AgencyMargins } from "@/lib/quotes/build-quote";

/** Márgenes de la página "Márgenes". Hasta ahora no llegaban a la cotización. */
export async function loadAgencyMargins(supabase: SupabaseClient, userId: string): Promise<AgencyMargins> {
  const { data, error } = await supabase.from("agency_margins").select("category, margin_percent").eq("user_id", userId);
  if (error) {
    console.error("[márgenes]", error.message);
    return {};
  }
  return Object.fromEntries((data ?? []).map((row) => [row.category, Number(row.margin_percent)])) as AgencyMargins;
}
