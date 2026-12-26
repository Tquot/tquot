import type { FetchJson } from "./types";

/** Lanza un lector de Apify y espera su resultado. `maxUsd` es el gasto máximo de esa búsqueda. */
export async function runActor<T>(
  { token, fetchJson }: { token: string; fetchJson: FetchJson },
  actor: string,
  input: Record<string, unknown>,
  { maxUsd = 0.2, seconds = 100 }: { maxUsd?: number; seconds?: number } = {},
): Promise<T[]> {
  const url = new URL(`https://api.apify.com/v2/acts/${actor.replace("/", "~")}/run-sync-get-dataset-items`);
  url.searchParams.set("token", token);
  url.searchParams.set("maxTotalChargeUsd", String(maxUsd));
  const data = (await fetchJson(url.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(seconds * 1000),
  })) as T[] | { error?: { message?: string } };
  if (!Array.isArray(data)) throw new Error(`Apify (${actor}): ${data?.error?.message ?? "respuesta no válida"}`);
  return data;
}
