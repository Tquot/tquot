// Trenes de Renfe (AVE, Avlo, Alvia...) y Ouigo con precio, a través de un lector de Apify.
// Documentación: https://apify.com/phantom-x64/spain-train-fares-scraper
// Límites conocidos: no incluye Iryo y Renfe solo se lee con pocas semanas de antelación.
import { formatMoney, round2 } from "./money";
import type { AutoItem, AutoLeg, FetchJson, Journey } from "./types";

const ACTOR = "https://api.apify.com/v2/acts/phantom-x64~spain-train-fares-scraper/run-sync-get-dataset-items";
const MAX_TRAINS = 60; // tope de resultados, y de gasto, por sentido

interface Train {
  operator: string;
  product: string;
  trainNumber: string;
  departureTime: string;
  arrivalTime: string;
  durationMinutes: number;
  departureStation: string;
  arrivalStation: string;
  price: number;
  direct: boolean;
}

interface TrainRecord extends Train {
  recordType: string;
  date: string;
  soldOut: boolean;
}

export function createTrains(token: string, fetchJson: FetchJson) {
  async function day(origin: string, to: string, date: string, directOnly?: boolean): Promise<Train[]> {
    const url = new URL(ACTOR);
    url.searchParams.set("token", token);
    const data = (await fetchJson(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routes: [`${origin} -> ${to}`],
        startDate: date,
        days: 1,
        directOnly: directOnly ?? false,
        includeSoldOut: false,
        output: "trains",
        maxItems: MAX_TRAINS,
      }),
      // Renfe tarda unos 25 segundos por sentido
      signal: AbortSignal.timeout(100_000),
    })) as TrainRecord[] | { error?: { message?: string } };
    if (!Array.isArray(data)) throw new Error(`Apify: ${data?.error?.message ?? "respuesta no válida"}`);
    return data.filter((t) => t.recordType === "train" && t.date === date && !t.soldOut && t.price > 0 && t.durationMinutes > 0);
  }

  return async (leg: AutoLeg, currency: string): Promise<AutoItem[]> => {
    if (currency !== "EUR") throw new Error("Los trenes solo tienen precio en euros");
    const city = leg.destinationCity ?? leg.destination;
    const [out, back] = await Promise.all([
      day(leg.origin!, city, leg.startDate, leg.directOnly),
      day(city, leg.origin!, leg.endDate, leg.directOnly),
    ]);
    if (!out.length || !back.length) return [];

    const people = leg.adults + leg.children;
    const items = new Map<string, AutoItem>();
    // Tres combinaciones: la más barata, la equilibrada y la más rápida, con el mismo criterio a la vuelta
    // Salvo la más barata, no madrugan: ida desde las 7 y vuelta desde mediodía, si hay
    for (const [pick, comfortable] of [[cheapest, false], [balanced, true], [fastest, true]] as const) {
      const a = pick(comfortable ? from(out, "07:00") : out);
      const b = pick(comfortable ? from(back, "12:00") : back);
      const each = round2(a.price + b.price);
      const id = `${leg.id}:tren:${a.operator}${a.trainNumber}-${b.operator}${b.trainNumber}`;
      items.set(id, {
        id,
        category: "trains",
        legId: leg.id,
        title: [...new Set([name(a), name(b)])].join(" y "),
        total: round2(each * people),
        currency,
        calculation: `${formatMoney(each, currency)} ida y vuelta × ${people} ${people === 1 ? "pasajero" : "pasajeros"}`,
        details: [
          { label: "Ida", value: describe(a, leg.startDate) },
          { label: "Vuelta", value: describe(b, leg.endDate) },
        ],
        outbound: journey(a, leg.startDate),
        inbound: journey(b, leg.endDate),
        warnings: [
          "Iryo no está en la búsqueda: compáralo antes de enviar",
          ...(leg.children ? ["Menores calculados a precio de adulto: puede salir más barato"] : []),
          ...(leg.accessible ? ["Reserva la plaza accesible y la asistencia con el operador"] : []),
        ],
        internal: { source: "Renfe y Ouigo", otherPrices: [], minutes: a.durationMinutes, stops: a.direct ? 0 : 1, earlyReturn: b.departureTime.padStart(5, "0") < "10:00" },
      });
    }
    return [...items.values()];
  };
}

const from = (list: Train[], time: string) => {
  const later = list.filter((t) => t.departureTime.padStart(5, "0") >= time);
  return later.length ? later : list;
};
const least = (list: Train[], score: (t: Train) => number) => list.reduce((a, b) => (score(b) < score(a) ? b : a));
const cheapest = (list: Train[]) => least(list, (t) => t.price + t.durationMinutes / 1e4);
const fastest = (list: Train[]) => least(list, (t) => t.durationMinutes + t.price / 1e4);
const balanced = (list: Train[]) => {
  const [price, minutes] = [cheapest(list).price, fastest(list).durationMinutes];
  return least(list, (t) => 0.6 * (t.price / price) + 0.4 * (t.durationMinutes / minutes));
};
// Renfe trae el producto (AVE, Avlo); Ouigo se llama igual que la compañía
const name = (t: Train) => (t.operator.toLowerCase() === t.product.toLowerCase() ? t.product : `${capitalize(t.operator)} ${t.product}`);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function journey(t: Train, date: string): Journey {
  return {
    carrier: name(t), number: t.trainNumber, date, from: t.departureStation, to: t.arrivalStation,
    fromName: t.departureStation, toName: t.arrivalStation, departure: t.departureTime, arrival: t.arrivalTime,
    minutes: t.durationMinutes, stops: t.direct ? 0 : 1, layovers: [], cabin: "",
  };
}

function describe(t: Train, date: string): string {
  const [y, m, d] = date.split("-");
  return [
    `${d}/${m}/${y}`,
    `${t.departureStation} ${t.departureTime} a ${t.arrivalStation} ${t.arrivalTime}`,
    t.direct ? "directo" : "con transbordo",
    `${Math.floor(t.durationMinutes / 60)} h ${t.durationMinutes % 60} min`,
    `tren ${t.trainNumber}`,
  ].join(" · ");
}
