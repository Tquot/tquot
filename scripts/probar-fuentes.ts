// Comprueba cada fuente de precios con las claves reales. Gasta unos céntimos y unas 5 búsquedas de SerpApi.
import Anthropic from "@anthropic-ai/sdk";
import { writeFileSync } from "node:fs";
import { test } from "vitest";
import { createCars } from "@/lib/live/cars";
import { createFerries, createFerryhopper } from "@/lib/live/ferries";
import { fetchJson } from "@/lib/live/fetch-json";
import { createReader, type MessagesClient } from "@/lib/live/read-request";
import { createSerpApi } from "@/lib/live/serpapi";
import { createTrains } from "@/lib/live/trains";
import { createTransfers } from "@/lib/live/transfers";
import type { AutoItem, AutoLeg, FetchJson } from "@/lib/live/types";
import { createViator } from "@/lib/live/viator";

const { ANTHROPIC_API_KEY, SERPAPI_KEY, APIFY_TOKEN, VIATOR_KEY } = process.env;
const secrets = [ANTHROPIC_API_KEY, SERPAPI_KEY, APIFY_TOKEN, VIATOR_KEY].filter((s): s is string => Boolean(s));
const hide = (text: string) => secrets.reduce((t, s) => t.replaceAll(s, "***"), text);

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const [start, end] = [day(20), day(23)];
const leg = (changes: Partial<AutoLeg>): AutoLeg => ({
  id: "l1", destination: "Sevilla", startDate: start, endDate: end, adults: 2, children: 0, rooms: 1, transport: "none", originCountry: "ES", destinationCountry: "ES", ...changes,
});

const lines: string[] = [`Prueba de fuentes de TQuot, ${new Date().toISOString()}. Viaje del ${start} al ${end}`];
const say = (line: string) => lines.push(hide(line));

/** Guarda la forma de cada respuesta para poder ajustar el lector si algún campo ha cambiado. */
function recorder() {
  const seen: string[] = [];
  const call: FetchJson = async (url, init) => {
    const data = await fetchJson(url, init);
    const first = Array.isArray(data) ? data[0] : data;
    seen.push(`${new URL(url).host}${new URL(url).pathname}: ${Array.isArray(data) ? `${data.length} registros. ` : ""}${JSON.stringify(first ?? null).slice(0, 900)}`);
    return data;
  };
  return { call, seen };
}

const currencies = new Set<string>();
// Aquí no hay cambio de moneda: solo se anota si una fuente no responde en euros
const convert = async (amount: number, from: string, to: string) => {
  if (from !== to) currencies.add(from);
  return amount;
};

async function check(name: string, key: string | undefined, keyName: string, run: (call: FetchJson) => Promise<AutoItem[]>) {
  if (!key) return say(`FALTA CLAVE  ${name}: pon ${keyName} en .env.local`);
  const { call, seen } = recorder();
  currencies.clear();
  const began = Date.now();
  try {
    const items = await run(call);
    const seconds = Math.round((Date.now() - began) / 1000);
    if (items.length) {
      say(`FUNCIONA     ${name}: ${items.length} resultados en ${seconds} s`);
      for (const i of items.slice(0, 2)) say(`             ${i.title}. ${i.total} ${i.currency} (${i.calculation})${i.board ? `. ${i.board}` : ""}`);
      if (currencies.size) say(`             Respondió en ${[...currencies].join(", ")}; TQuot lo pasa a euros`);
    } else {
      say(`SIN DATOS    ${name}, tras ${seconds} s. Respuesta recibida:`);
      seen.forEach((s) => say(`             ${s}`));
    }
  } catch (error) {
    say(`FALLA        ${name}: ${(error as Error).message}`);
    seen.forEach((s) => say(`             ${s}`));
  }
}

test("fuentes reales", async () => {
  if (ANTHROPIC_API_KEY) {
    try {
      const read = createReader(new Anthropic({ apiKey: ANTHROPIC_API_KEY }) as unknown as MessagesClient);
      const r = await read(`Hola, somos 2 adultos de Madrid y vamos a Sevilla del ${start} al ${end} en tren, con media pensión, traslados desde la estación, coche de alquiler y seguro de viaje.`);
      const [l] = r.legs;
      const good = !r.questions.length && l.transport === "train" && l.board === "half" && l.transfers && l.car && r.want.insurance;
      say(`${good ? "FUNCIONA     " : "REVISAR      "}Lectura de la petición: ${JSON.stringify({ ...l, preguntas: r.questions, seguro: r.want.insurance })}`);
    } catch (error) {
      say(`FALLA        Lectura de la petición: ${(error as Error).message}`);
    }
  } else say("FALTA CLAVE  Lectura de la petición: pon ANTHROPIC_API_KEY en .env.local");

  const flight = leg({ destination: "Lanzarote", origin: "Madrid", originAirport: "MAD", destinationAirport: "ACE", transport: "flight" });
  const at = { station: "Aeropuerto de Lanzarote (ACE)", lodging: "Puerto del Carmen, Lanzarote", arrival: `${start}T11:00`, departure: `${end}T15:00` };
  await Promise.all([
    check("Vuelos (Google Flights)", SERPAPI_KEY, "SERPAPI_KEY", async (call) => {
      const google = createSerpApi(SERPAPI_KEY!, call);
      const [first] = await google.outboundFlights(flight, "EUR");
      const full = first && (await google.withReturn(first, flight, "EUR"));
      return full ? [full] : [];
    }),
    check("Hoteles y régimen (Booking)", SERPAPI_KEY, "SERPAPI_KEY", (call) => createSerpApi(SERPAPI_KEY!, call).hotels(leg({ board: "breakfast" }), "EUR")),
    check("Trenes en España (Renfe, Ouigo, Iryo)", APIFY_TOKEN, "APIFY_TOKEN", (call) => createTrains(APIFY_TOKEN!, call, convert)(leg({ origin: "Madrid", transport: "train" }), "EUR")),
    check("Trenes en Europa (Trainline)", APIFY_TOKEN, "APIFY_TOKEN", (call) =>
      createTrains(APIFY_TOKEN!, call, convert)(leg({ origin: "Paris", originCountry: "FR", destination: "Lyon", destinationCountry: "FR", transport: "train" }), "EUR")),
    check("Traslados (Booking Taxi)", APIFY_TOKEN, "APIFY_TOKEN", (call) => createTransfers(APIFY_TOKEN!, call, convert)(flight, at, "EUR")),
    check("Coche de alquiler (Kayak)", APIFY_TOKEN, "APIFY_TOKEN", (call) => createCars(APIFY_TOKEN!, call, convert)(flight, { pickup: `${start}T11:30`, dropoff: `${end}T15:00` }, "EUR")),
    check("Experiencias (Viator)", VIATOR_KEY, "VIATOR_KEY", (call) => createViator(VIATOR_KEY!, call, convert)(leg({}), "EUR")),
    check("Ferris (Ferryhopper)", "sin clave", "", (call) => {
      void call;
      const ferryhopper = createFerryhopper();
      return createFerries(async (tool, args) => {
        const data = await ferryhopper(tool, args);
        ferrySample = JSON.stringify(data).slice(0, 1500);
        return data;
      }, convert)(leg({ origin: "Barcelona", destination: "Palma", transport: "ferry" }), "EUR");
    }),
  ]);
  if (lines.some((l) => /^(SIN DATOS|FALLA)\s+Ferris/.test(l)) && ferrySample) say(`             ${ferrySample}`);

  const report = lines.join("\n");
  writeFileSync("resultado-fuentes.txt", report);
  console.log(`\n${report}\n\nGuardado en resultado-fuentes.txt`);
});

let ferrySample = "";
