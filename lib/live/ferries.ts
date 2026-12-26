// Ferris con horario y precio por persona, del servidor público de Ferryhopper. No necesita clave.
// Documentación: https://ferryhopper.github.io/fh-mcp
import { formatMoney, round2 } from "./money";
import type { AutoItem, AutoLeg, Convert, Journey } from "./types";

const SERVER = "https://mcp.ferryhopper.com/mcp";
export type CallTool = (tool: string, args: Record<string, unknown>) => Promise<unknown>;

/** Cliente mínimo del protocolo MCP: abre sesión y llama a una herramienta de solo lectura. */
export function createFerryhopper(request: typeof fetch = fetch): CallTool {
  return async (tool, args) => {
    let session: string | null = null;
    const post = async (body: object) => {
      const response = await request(SERVER, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...(session ? { "Mcp-Session-Id": session } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", ...body }),
        signal: AbortSignal.timeout(40_000),
      });
      if (!response.ok) throw new Error(`Ferryhopper ha respondido con el error ${response.status}`);
      session = response.headers.get("mcp-session-id") ?? session;
      return readRpc(await response.text());
    };

    await post({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "tquot", version: "1.0.0" } } });
    await post({ method: "notifications/initialized" });
    const reply = await post({ id: 2, method: "tools/call", params: { name: tool, arguments: args } });
    const result = reply?.result;
    if (!result || result.isError) throw new Error(`Ferryhopper: ${reply?.error?.message ?? result?.content?.[0]?.text ?? "respuesta no válida"}`);
    if (result.structuredContent) return result.structuredContent;
    return JSON.parse(result.content?.find((c) => c.type === "text")?.text ?? "null");
  };
}

interface Rpc {
  id?: number;
  result?: { isError?: boolean; structuredContent?: unknown; content?: { type: string; text?: string }[] };
  error?: { message?: string };
}

/** La respuesta puede llegar como JSON o como flujo de eventos ("data: {...}"). */
function readRpc(text: string): Rpc | null {
  if (!text.trim()) return null;
  if (text.trimStart().startsWith("{")) return JSON.parse(text) as Rpc;
  const messages = text
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as Rpc);
  return messages.find((m) => m.result || m.error) ?? null;
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isObject) : []);
/** Nombre en texto o dentro de un objeto con "name". */
const label = (...values: unknown[]): string => {
  for (const v of values) {
    if (typeof v === "string" && v) return v;
    if (isObject(v) && typeof v.name === "string" && v.name) return v.name;
  }
  return "";
};

/** Fecha y hora de salida o llegada: la documentación no fija el nombre exacto del campo. */
function moment(segment: Loose, start: RegExp): string | null {
  for (const [key, value] of Object.entries(segment))
    if (start.test(key) && typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return value.slice(0, 16);
  return null;
}

interface Sailing {
  operator: string;
  vessel: string;
  from: string;
  to: string;
  departs: string;
  arrives: string;
  minutes: number;
  price: number;
  seat: string;
  changes: number;
}

function readSailings(data: unknown, date: string): { sailing: Sailing; currency: string }[] {
  const leg = list(isObject(data) ? data.legs : null)[0];
  return list(leg?.options).flatMap((option) => {
    const segments = list(option.segments);
    if (!segments.length) return [];
    let cents = 0;
    let currency = "EUR";
    const seats: string[] = [];
    for (const segment of segments) {
      const offers = list(segment.accommodations)
        .map((a) => ({ a, p: isObject(a.expectedPrice) ? a.expectedPrice : null }))
        .filter((o) => Number(o.p?.totalPriceInCents) > 0)
        .sort((x, y) => Number(x.p!.totalPriceInCents) - Number(y.p!.totalPriceInCents));
      if (!offers.length) return [];
      cents += Number(offers[0].p!.totalPriceInCents);
      if (typeof offers[0].p!.currency === "string") currency = offers[0].p!.currency;
      seats.push(label(offers[0].a.name, offers[0].a.description, offers[0].a.type));
    }
    const [first, last] = [segments[0], segments[segments.length - 1]];
    const departs = moment(first, /^depart/i);
    const arrives = moment(last, /^arriv/i);
    if (!departs || !arrives || !departs.startsWith(date)) return [];
    const sailing: Sailing = {
      operator: [...new Set(segments.map((s) => label(s.operator, s.company)).filter(Boolean))].join(" + ") || "Ferri",
      vessel: label(first.vessel),
      from: label(first.departurePort, leg.departurePort),
      to: label(last.arrivalPort, leg.arrivalPort),
      departs, arrives,
      minutes: Math.max(1, Math.round((Date.parse(`${arrives}:00Z`) - Date.parse(`${departs}:00Z`)) / 60_000)),
      price: cents / 100,
      seat: seats.filter(Boolean).join(" y "),
      changes: segments.length - 1,
    };
    return [{ sailing, currency }];
  });
}

export function createFerries(call: CallTool, convert: Convert) {
  async function day(origin: string, to: string, date: string, currency: string): Promise<Sailing[]> {
    const data = await call("search_ferry_trips", { legs: [{ departureLocation: origin, arrivalLocation: to, departureDate: date }] });
    return Promise.all(
      readSailings(data, date).map(async ({ sailing, currency: paid }) => ({ ...sailing, price: await convert(sailing.price, paid, currency) })),
    );
  }

  return async (leg: AutoLeg, currency: string): Promise<AutoItem[]> => {
    const port = leg.destinationCity ?? leg.destination;
    const [out, back] = await Promise.all([day(leg.origin!, port, leg.startDate, currency), day(port, leg.origin!, leg.endDate, currency)]);
    if (!out.length || !back.length) return [];
    const people = leg.adults + leg.children;
    const items = new Map<string, AutoItem>();
    for (const pick of [cheapest, balanced, fastest]) {
      const [a, b] = [pick(out), pick(back)];
      const each = round2(a.price + b.price);
      const id = `${leg.id}:ferri:${a.departs}-${b.departs}-${a.operator}`;
      items.set(id, {
        id,
        category: "ferries",
        legId: leg.id,
        title: `Ferri ${[...new Set([a.operator, b.operator])].join(" y ")}`,
        total: round2(each * people),
        currency,
        calculation: `${formatMoney(each, currency)} ida y vuelta × ${people} ${people === 1 ? "pasajero" : "pasajeros"}`,
        details: [
          { label: "Ida", value: describe(a) },
          { label: "Vuelta", value: describe(b) },
        ],
        outbound: journey(a),
        inbound: journey(b),
        warnings: [
          "Precio orientativo por persona, sin vehículo ni camarote: confírmalo en Ferryhopper",
          "Sin aplicar el descuento de residente",
          ...(leg.children ? ["Menores calculados a precio de adulto: puede salir más barato"] : []),
          ...(leg.accessible ? ["Confirma con la naviera el embarque y el camarote accesibles"] : []),
        ],
        internal: { source: "Ferryhopper", url: "https://www.ferryhopper.com/es/", otherPrices: [], minutes: a.minutes, stops: a.changes },
      });
    }
    return [...items.values()];
  };
}

const least = (all: Sailing[], score: (s: Sailing) => number) => all.reduce((a, b) => (score(b) < score(a) ? b : a));
const cheapest = (all: Sailing[]) => least(all, (s) => s.price + s.minutes / 1e5);
const fastest = (all: Sailing[]) => least(all, (s) => s.minutes + s.price / 1e5);
const balanced = (all: Sailing[]) => {
  const [price, minutes] = [cheapest(all).price, fastest(all).minutes];
  return least(all, (s) => 0.6 * (s.price / price) + 0.4 * (s.minutes / minutes));
};

function journey(s: Sailing): Journey {
  return {
    carrier: s.operator, number: s.vessel, date: s.departs.slice(0, 10), from: s.from, to: s.to, fromName: s.from, toName: s.to,
    departure: s.departs.slice(11), arrival: s.arrives.slice(11), arrivalDate: s.arrives.slice(0, 10),
    minutes: s.minutes, stops: s.changes, layovers: [], cabin: s.seat,
  };
}

function describe(s: Sailing): string {
  return [
    s.departs.slice(0, 10).split("-").reverse().join("/"),
    `${s.from} ${s.departs.slice(11)} a ${s.to} ${s.arrives.slice(11)}`,
    `${Math.floor(s.minutes / 60)} h ${s.minutes % 60} min`,
    ...(s.vessel ? [`barco ${s.vessel}`] : []),
  ].join(" · ");
}
