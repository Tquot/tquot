// Traslados privados de Booking Taxi. https://apify.com/romy/booking-airport-taxi-scraper
import { runActor } from "./apify";
import { printDateTime } from "./clock";
import { formatMoney, round2 } from "./money";
import type { AutoItem, AutoLeg, Convert, FetchJson } from "./types";

const ACTOR = "romy/booking-airport-taxi-scraper";

interface TaxiQuote {
  supplier?: { name?: string };
  vehicle?: { type?: string; maxPassengers?: number };
  price?: number;
  currency?: string;
}

export interface TransferRide {
  /** Aeropuerto, estación o puerto, con su ciudad. */
  station: string;
  /** Hotel o zona donde se alojan. */
  lodging: string;
  /** Hora local de recogida a la llegada y para la vuelta: "2027-05-10T09:35". */
  arrival: string;
  departure: string;
}

const VEHICLES: Record<string, string> = {
  standard: "turismo", executive: "berlina ejecutiva", luxury: "vehículo de lujo", people_carrier: "monovolumen", "people carrier": "monovolumen",
  large_people_carrier: "monovolumen grande", "large people carrier": "monovolumen grande", minibus: "minibús", electric_standard: "turismo eléctrico",
};

export function createTransfers(token: string, fetchJson: FetchJson, convert: Convert) {
  async function ride(from: string, to: string, at: string, people: number, currency: string) {
    const quotes = await runActor<TaxiQuote>({ token, fetchJson }, ACTOR, {
      pickupQuery: from, dropoffQuery: to, pickupDatetime: `${at}:00`, passengers: people, currency,
    });
    const best = new Map<string, { price: number; cars: number; supplier: string; seats: number }>();
    for (const q of quotes) {
      const seats = q.vehicle?.maxPassengers ?? 0;
      const type = q.vehicle?.type;
      if (!type || !(seats > 0) || !((q.price ?? 0) > 0)) continue;
      const cars = Math.ceil(people / seats);
      // Booking puede responder en la moneda del país aunque se pidan euros
      const price = round2((await convert(q.price!, q.currency ?? currency, currency)) * cars);
      if (price < (best.get(type)?.price ?? Infinity)) best.set(type, { price, cars, supplier: q.supplier?.name ?? "", seats });
    }
    return best;
  }

  return async (leg: AutoLeg, trip: TransferRide, currency: string): Promise<AutoItem[]> => {
    const people = leg.adults + leg.children;
    const [there, home] = await Promise.all([
      ride(trip.station, trip.lodging, trip.arrival, people, currency),
      ride(trip.lodging, trip.station, trip.departure, people, currency),
    ]);
    return [...there.entries()]
      .filter(([type]) => home.has(type))
      .map(([type, a]): AutoItem => {
        const b = home.get(type)!;
        const vehicle = VEHICLES[type.toLowerCase()] ?? type;
        const cars = Math.max(a.cars, b.cars);
        return {
          id: `${leg.id}:traslado:${type}`,
          category: "transfers",
          legId: leg.id,
          title: `Traslado privado de llegada y salida en ${vehicle}`,
          total: round2(a.price + b.price),
          currency,
          calculation: `${formatMoney(a.price, currency)} a la llegada y ${formatMoney(b.price, currency)} a la salida${cars > 1 ? `, con ${cars} vehículos` : ""}`,
          details: [
            { label: "Llegada", value: `${printDateTime(trip.arrival)}, ${trip.station} a ${trip.lodging}` },
            { label: "Salida", value: `${printDateTime(trip.departure)}, ${trip.lodging} a ${trip.station}` },
            { label: "Para", value: `${people} ${people === 1 ? "persona" : "personas"}${cars > 1 ? ` en ${cars} vehículos` : ""}` },
          ],
          warnings: [
            "Si cambias de hotel o de horario, el traslado puede cambiar de precio",
            ...(leg.children ? ["Pide las sillas infantiles"] : []),
            ...(leg.accessible ? ["No indica si el vehículo tiene rampa o plataforma: confírmalo o usa un proveedor accesible"] : []),
          ],
          internal: { source: `${[...new Set([a.supplier, b.supplier])].filter(Boolean).join(" y ") || "Booking"} (Booking Taxi)`, url: "https://taxi.booking.com/", otherPrices: [] },
        };
      })
      .sort((x, y) => x.total - y.total)
      .slice(0, 5);
  };
}
