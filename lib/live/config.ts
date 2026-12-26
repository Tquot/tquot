import "server-only";
import { client } from "@/lib/parser/anthropic-client";
import { fetchJson } from "./fetch-json";
import { createReader, type MessagesClient } from "./read-request";
import type { AutoDeps } from "./search-trip";
import { createSerpApi } from "./serpapi";
import { createTrains } from "./trains";
import type { FetchJson } from "./types";
import { createViator } from "./viator";

/** Con estas dos claves TQuot cotiza con precios reales. Sin ellas, funciona como antes. */
export function isLiveEnabled(): boolean {
  return Boolean(process.env.SERPAPI_KEY && process.env.ANTHROPIC_API_KEY);
}

const CACHE_MS = 30 * 60_000;
const cache = new Map<string, { at: number; data: Promise<unknown> }>();

/** La misma búsqueda en 30 minutos no se paga dos veces (por ejemplo, al cambiar solo el hotel). */
const cachedFetch: FetchJson = (url, init) => {
  const key = `${url}\n${init?.body ?? ""}`;
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at > CACHE_MS) cache.delete(k);
  const hit = cache.get(key);
  if (hit) return hit.data;
  const data = fetchJson(url, init);
  cache.set(key, { at: now, data });
  data.catch(() => cache.delete(key));
  return data;
};

export function liveSources(): AutoDeps {
  const { SERPAPI_KEY, APIFY_TOKEN, VIATOR_KEY } = process.env;
  return {
    serpapi: createSerpApi(SERPAPI_KEY!, cachedFetch),
    trains: APIFY_TOKEN ? createTrains(APIFY_TOKEN, cachedFetch) : undefined,
    activities: VIATOR_KEY ? createViator(VIATOR_KEY, cachedFetch) : undefined,
  };
}

export const readLiveRequest = createReader(client as unknown as MessagesClient);
