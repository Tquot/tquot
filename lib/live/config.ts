import "server-only";
import { getRate } from "@/lib/currency/rates";
import { client } from "@/lib/parser/anthropic-client";
import { createCars } from "./cars";
import { fetchJson } from "./fetch-json";
import { createFerries, createFerryhopper, type CallTool } from "./ferries";
import { key } from "./keys";
import { createReader, type MessagesClient } from "./read-request";
import type { AutoDeps } from "./search-trip";
import { createSerpApi } from "./serpapi";
import { createTrains } from "./trains";
import { createTransfers } from "./transfers";
import type { Convert, FetchJson } from "./types";
import { createViator } from "./viator";

/** Con estas dos claves TQuot cotiza con precios reales. Sin ellas, funciona como antes. */
export function isLiveEnabled(): boolean {
  return Boolean(key("SERPAPI_KEY") && key("ANTHROPIC_API_KEY"));
}

const CACHE_MS = 30 * 60_000;
const cache = new Map<string, { at: number; data: Promise<unknown> }>();

/** La misma búsqueda en 30 minutos no se paga dos veces (por ejemplo, al cambiar solo el hotel). */
function cached(key: string, run: () => Promise<unknown>): Promise<unknown> {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at > CACHE_MS) cache.delete(k);
  const hit = cache.get(key);
  if (hit) return hit.data;
  const data = run();
  cache.set(key, { at: now, data });
  data.catch(() => cache.delete(key));
  return data;
}

const cachedFetch: FetchJson = (url, init) => cached(`${url}\n${init?.body ?? ""}`, () => fetchJson(url, init));

const convert: Convert = async (amount, from, to) => (from === to ? amount : amount * (await getRate(from, to)));

const ferryhopper = createFerryhopper();
const cachedFerries: CallTool = (tool, args) => cached(`ferryhopper\n${tool}\n${JSON.stringify(args)}`, () => ferryhopper(tool, args));

export function liveSources(): AutoDeps {
  const [SERPAPI_KEY, APIFY_TOKEN, VIATOR_KEY] = [key("SERPAPI_KEY"), key("APIFY_TOKEN"), key("VIATOR_KEY")];
  return {
    serpapi: createSerpApi(SERPAPI_KEY!, cachedFetch),
    trains: APIFY_TOKEN ? createTrains(APIFY_TOKEN, cachedFetch, convert) : undefined,
    transfers: APIFY_TOKEN ? createTransfers(APIFY_TOKEN, cachedFetch, convert) : undefined,
    cars: APIFY_TOKEN ? createCars(APIFY_TOKEN, cachedFetch, convert) : undefined,
    ferries: createFerries(cachedFerries, convert),
    activities: VIATOR_KEY ? createViator(VIATOR_KEY, cachedFetch, convert) : undefined,
  };
}

export const readLiveRequest = createReader(client as unknown as MessagesClient);
