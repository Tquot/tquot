// Dice si las claves de precios reales están puestas y si funcionan. Nunca devuelve su valor.
import "server-only";
import { key, type KeyName } from "./keys";

export interface SourceStatus {
  name: KeyName;
  purpose: string;
  state: "ok" | "missing" | "rejected" | "unreachable";
  /** Qué pasa y cómo se arregla, en palabras del agente. */
  detail: string;
}

export interface LiveStatus {
  /** Con lectura y SerpApi en marcha ya se cotiza con precios reales. */
  live: boolean;
  preview: boolean;
  sources: SourceStatus[];
}

interface Source {
  name: KeyName;
  purpose: string;
  /** Nombres parecidos: para avisar de una errata al crear la variable. */
  similar: RegExp;
  request: (key: string) => [string, RequestInit?];
  ok?: (data: Record<string, unknown>) => string;
}

export const SOURCES: Source[] = [
  {
    name: "ANTHROPIC_API_KEY",
    purpose: "leer la petición",
    similar: /ant?h?rop|claude.*key/i,
    // Una respuesta de un token: comprueba a la vez clave, modelo y saldo
    request: (k) => ["https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": k, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.READER_MODEL ?? "claude-haiku-5-5", max_tokens: 1, messages: [{ role: "user", content: "hola" }] }),
    }],
  },
  {
    name: "SERPAPI_KEY",
    purpose: "vuelos, hoteles y restaurantes",
    similar: /ser.*api|serp/i,
    request: (k) => [`https://serpapi.com/account.json?api_key=${encodeURIComponent(k)}`],
    ok: (d) => (typeof d.total_searches_left === "number" ? `quedan ${d.total_searches_left} búsquedas este mes` : ""),
  },
  {
    name: "APIFY_TOKEN",
    purpose: "trenes, traslados y coche",
    similar: /api?f[iy]/i,
    request: (k) => ["https://api.apify.com/v2/users/me", { headers: { Authorization: `Bearer ${k}` } }],
  },
  { name: "VIATOR_KEY", purpose: "experiencias con precio", similar: /viator/i, request: () => ["https://api.viator.com/partner/destinations"] },
];

export async function checkSource(source: Source, value = key(source.name), request: typeof fetch = fetch, names = Object.keys(process.env)): Promise<SourceStatus> {
  const { name, purpose } = source;
  if (!value) {
    const typo = names.find((n) => n !== name && source.similar.test(n) && !/MODEL|URL/.test(n));
    return { name, purpose, state: "missing", detail: typo ? `en Vercel se llama ${typo} y debe llamarse ${name}` : `falta ${name} en esta versión` };
  }
  // Viator solo se comprueba al buscar: su respuesta de prueba es muy pesada
  if (name === "VIATOR_KEY") return { name, purpose, state: "ok", detail: "" };
  try {
    const [url, init] = source.request(value);
    const response = await request(url, { ...init, signal: AbortSignal.timeout(12_000) });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.ok && !data.error) return { name, purpose, state: "ok", detail: source.ok?.(data) ?? "" };
    const message = JSON.stringify(data.error ?? "");
    if (/credit balance|billing/i.test(message)) return { name, purpose, state: "rejected", detail: "la clave es buena, pero la cuenta no tiene saldo" };
    if (response.status === 401 || response.status === 403) return { name, purpose, state: "rejected", detail: "la clave no es válida: cópiala entera otra vez" };
    return { name, purpose, state: "unreachable", detail: `ha respondido con el error ${response.status}` };
  } catch {
    return { name, purpose, state: "unreachable", detail: "no ha respondido: prueba de nuevo en un minuto" };
  }
}

let last: { at: number; status: Promise<LiveStatus> } | null = null;

export function liveStatus(): Promise<LiveStatus> {
  if (!last || Date.now() - last.at > 5 * 60_000) {
    last = {
      at: Date.now(),
      status: Promise.all(SOURCES.map((s) => checkSource(s))).then((sources) => {
        const ok = (name: KeyName) => sources.some((s) => s.name === name && s.state === "ok");
        const live = ok("ANTHROPIC_API_KEY") && ok("SERPAPI_KEY");
        if (!live) last = null; // al corregir una clave se ve enseguida
        return { live, preview: process.env.VERCEL_ENV === "preview", sources };
      }),
    };
  }
  return last.status;
}
