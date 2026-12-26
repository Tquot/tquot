// Trenes con precio, por dos vías que se complementan:
// - Renfe y Ouigo, leídos de sus webs (https://apify.com/phantom-x64/spain-train-fares-scraper).
//   Renfe solo se puede leer con pocas semanas de antelación.
// - Trainline (https://apify.com/rl1987/trainline-api-scraper): Iryo, el resto de Europa y fechas más lejanas.
import { runActor } from "./apify";
import { addMinutes } from "./clock";
import { formatMoney, normalizeText, round2 } from "./money";
import type { AutoItem, AutoLeg, Convert, FetchJson, Journey } from "./types";

const SPAIN = "phantom-x64/spain-train-fares-scraper";
const EUROPE = "rl1987/trainline-api-scraper";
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

interface SpainRecord extends Train {
  recordType: string;
  date: string;
  soldOut: boolean;
}

interface EuropeRecord {
  recordType?: string;
  departAt?: string;
  arriveAt?: string;
  durationMinutes?: number | null;
  changes?: number;
  carriers?: string[];
  standardPrice?: number | string | null;
  currency?: string;
  legs?: { transportMode?: string }[];
}

export function createTrains(token: string, fetchJson: FetchJson, convert: Convert) {
  const apify = { token, fetchJson };

  async function spain(origin: string, to: string, date: string, directOnly = false): Promise<Train[]> {
    // Renfe tarda unos 25 segundos por sentido
    const data = await runActor<SpainRecord>(apify, SPAIN, {
      routes: [`${origin} -> ${to}`], startDate: date, days: 1, directOnly, includeSoldOut: false, output: "trains", maxItems: MAX_TRAINS,
    });
    return data.filter((t) => t.recordType === "train" && t.date === date && !t.soldOut && t.price > 0 && t.durationMinutes > 0);
  }

  async function europe(origin: string, to: string, date: string, currency: string, directOnly = false): Promise<Train[]> {
    const data = await runActor<EuropeRecord>(apify, EUROPE, {
      mode: "journeys", origin, destination: to, departureDate: date, currency, maxServicesPerSearch: MAX_TRAINS,
    });
    const trains = await Promise.all(
      data.map(async (r): Promise<Train | null> => {
        const amount = Number(r.standardPrice ?? 0);
        const { departAt, arriveAt } = r;
        // Sin precio, de otro día o con algún tramo en autobús: fuera
        if (!departAt || !arriveAt || !(amount > 0) || !departAt.startsWith(date)) return null;
        if (r.legs?.some((l) => /bus|coach/i.test(l.transportMode ?? ""))) return null;
        const minutes = r.durationMinutes ?? Math.round((Date.parse(arriveAt) - Date.parse(departAt)) / 60_000);
        const direct = (r.changes ?? 0) === 0;
        if (!(minutes > 0) || (directOnly && !direct)) return null;
        const operator = [...new Set(r.carriers ?? [])].join(" + ") || "Tren";
        return {
          operator, product: operator, trainNumber: "", departureTime: departAt.slice(11, 16), arrivalTime: arriveAt.slice(11, 16),
          durationMinutes: minutes, departureStation: origin, arrivalStation: to, price: await convert(amount, r.currency ?? currency, currency), direct,
        };
      }),
    );
    return trains.filter((t): t is Train => t !== null);
  }

  /** Junta las dos vías. Si una falla, sirve la otra. */
  async function day(origin: string, to: string, date: string, leg: AutoLeg, currency: string) {
    const inSpain = (leg.originCountry ?? "ES") === "ES" && (leg.destinationCountry ?? "ES") === "ES";
    const [local, wide] = await Promise.allSettled([
      inSpain ? spain(origin, to, date, leg.directOnly) : Promise.resolve([]),
      europe(origin, to, date, currency, leg.directOnly),
    ]);
    if (wide.status === "rejected" && (local.status === "rejected" || !inSpain)) throw wide.reason;
    for (const r of [local, wide]) if (r.status === "rejected") console.error("[trenes]", (r.reason as Error).message);

    const trains = local.status === "fulfilled" ? [...local.value] : [];
    const key = (t: Train) => `${t.departureTime.padStart(5, "0")}${t.arrivalTime.padStart(5, "0")}`;
    const known = new Set(trains.map(key));
    // El mismo tren por las dos vías: vale el precio de la compañía
    if (wide.status === "fulfilled") trains.push(...wide.value.filter((t) => !known.has(key(t))));
    return { trains, inSpain, wideFailed: wide.status === "rejected" };
  }

  return async (leg: AutoLeg, currency: string): Promise<AutoItem[]> => {
    const city = leg.destinationCity ?? leg.destination;
    const [there, home] = await Promise.all([
      day(leg.origin!, city, leg.startDate, leg, currency),
      day(city, leg.origin!, leg.endDate, leg, currency),
    ]);
    const [out, back] = [there.trains, home.trains];
    if (!out.length || !back.length) return [];

    const shared: string[] = [];
    if (there.wideFailed || home.wideFailed) shared.push("Iryo no se ha podido consultar: compáralo antes de enviar");
    if (there.inSpain && ![...out, ...back].some((t) => /renfe|ave|avlo/i.test(normalizeText(t.operator))))
      shared.push("Renfe no da precio para estas fechas: puede que aún no haya abierto la venta");
    if (leg.children) shared.push("Menores calculados a precio de adulto: puede salir más barato");
    if (leg.accessible) shared.push("Reserva la plaza accesible y la asistencia con el operador");

    const people = leg.adults + leg.children;
    const items = new Map<string, AutoItem>();
    // Tres combinaciones: la más barata, la equilibrada y la más rápida, con el mismo criterio a la vuelta
    // Salvo la más barata, no madrugan: ida desde las 7 y vuelta desde mediodía, si hay
    for (const [pick, comfortable] of [[cheapest, false], [balanced, true], [fastest, true]] as const) {
      const a = pick(comfortable ? from(out, "07:00") : out);
      const b = pick(comfortable ? from(back, "12:00") : back);
      const each = round2(a.price + b.price);
      const code = (t: Train) => `${t.operator}${t.trainNumber || t.departureTime}`;
      const id = `${leg.id}:tren:${code(a)}-${code(b)}`;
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
        warnings: shared,
        internal: {
          source: a.trainNumber && b.trainNumber ? "Web de la compañía" : "Trainline",
          otherPrices: [], minutes: a.durationMinutes, stops: a.direct ? 0 : 1, earlyReturn: b.departureTime.padStart(5, "0") < "10:00",
        },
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
// Renfe trae el producto (AVE, Avlo); los demás se llaman igual que la compañía
const name = (t: Train) => (t.operator.toLowerCase() === t.product.toLowerCase() ? t.product : `${capitalize(t.operator)} ${t.product}`);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function journey(t: Train, date: string): Journey {
  const departure = t.departureTime.padStart(5, "0");
  return {
    carrier: name(t), number: t.trainNumber, date, from: t.departureStation, to: t.arrivalStation,
    fromName: t.departureStation, toName: t.arrivalStation, departure: t.departureTime, arrival: t.arrivalTime,
    arrivalDate: addMinutes(`${date}T${departure}`, t.durationMinutes).slice(0, 10),
    minutes: t.durationMinutes, stops: t.direct ? 0 : 1, layovers: [], cabin: "",
  };
}

function describe(t: Train, date: string): string {
  return [
    date.split("-").reverse().join("/"),
    `${t.departureStation} ${t.departureTime} a ${t.arrivalStation} ${t.arrivalTime}`,
    t.direct ? "directo" : "con transbordo",
    `${Math.floor(t.durationMinutes / 60)} h ${t.durationMinutes % 60} min`,
    ...(t.trainNumber ? [`tren ${t.trainNumber}`] : []),
  ].join(" · ");
}
