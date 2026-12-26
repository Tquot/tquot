// Coches de alquiler de Kayak. https://apify.com/automation-lab/kayak-car-rental-scraper
import { runActor } from "./apify";
import { printDateTime } from "./clock";
import { formatMoney, round2 } from "./money";
import type { AutoItem, AutoLeg, Convert, FetchJson } from "./types";

const ACTOR = "automation-lab/kayak-car-rental-scraper";
// La web de cada país fija la moneda. La alemana está documentada y también da euros, por si la española falla
const SITES = ["kayak.es", "kayak.de"];

interface CarOffer {
  carName?: string;
  carClass?: string;
  carTypeGroups?: string[];
  seats?: number;
  transmission?: string;
  rentalCompany?: string;
  bookingSite?: string;
  totalPrice?: number;
  currency?: string;
  freeCancellation?: boolean;
  mileagePolicy?: string;
  fuelPolicy?: string;
  bookingUrl?: string;
  searchUrl?: string;
  carImageUrl?: string;
  pickupLocationType?: string;
}

/** Recogida y devolución en hora local: "2027-05-10T10:00". */
export interface CarTimes {
  pickup: string;
  dropoff: string;
}

export function createCars(token: string, fetchJson: FetchJson, convert: Convert) {
  async function search(place: string, times: CarTimes): Promise<CarOffer[]> {
    let failure: unknown;
    for (const kayakSite of SITES) {
      try {
        return await runActor<CarOffer>({ token, fetchJson }, ACTOR, {
          pickupLocations: [place],
          pickupDate: times.pickup.slice(0, 10),
          dropoffDate: times.dropoff.slice(0, 10),
          pickupTime: times.pickup.slice(11),
          dropoffTime: times.dropoff.slice(11),
          maxOffersPerSearch: 60,
          kayakSite,
        });
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  }

  return async (leg: AutoLeg, times: CarTimes, currency: string): Promise<AutoItem[]> => {
    const flying = leg.transport === "flight" || leg.transport === "any" || leg.transport === "none";
    const place = (flying ? leg.destinationAirport : undefined) ?? leg.destinationCity ?? leg.destination;
    const people = leg.adults + leg.children;
    const offers = (await search(place, times)).filter((o) => (o.totalPrice ?? 0) > 0 && (o.seats ?? 0) >= people);

    const priced = await Promise.all(
      offers.map(async (o) => ({ o, total: round2(await convert(o.totalPrice!, o.currency ?? currency, currency)) })),
    );
    // El más barato de cada categoría y cambio: bastan para elegir
    const best = new Map<string, (typeof priced)[number]>();
    for (const p of priced.sort((a, b) => a.total - b.total)) {
      const key = `${p.o.carClass}|${p.o.transmission}`;
      if (!best.has(key)) best.set(key, p);
    }
    return [...best.values()].slice(0, 8).map(({ o, total }, i): AutoItem => {
      const automatic = /auto/i.test(o.transmission ?? "");
      const unlimited = /unlimited/i.test(o.mileagePolicy ?? "");
      return {
        id: `${leg.id}:coche:${i}`,
        category: "cars",
        legId: leg.id,
        title: `Coche de alquiler: ${o.carName ?? o.carClass ?? "turismo"} o similar`,
        total,
        currency,
        calculation: `${formatMoney(total, currency)} por todo el alquiler, con ${o.rentalCompany ?? "la compañía"}`,
        details: [
          { label: "Recogida", value: printDateTime(times.pickup) },
          { label: "Devolución", value: printDateTime(times.dropoff) },
          { label: "Plazas", value: String(o.seats) },
          { label: "Cambio", value: automatic ? "automático" : "manual" },
          ...(unlimited ? [{ label: "Kilometraje", value: "ilimitado" }] : []),
        ],
        warnings: [
          "Comprueba fianza, franquicia, edad del conductor y conductor adicional",
          ...(o.freeCancellation ? [] : ["Sin cancelación gratuita, según Kayak"]),
          ...(unlimited ? [] : ["Kilometraje limitado o sin indicar"]),
          ...(leg.accessible ? ["No indica si hay vehículo accesible: si hace falta, pídelo a un proveedor especializado"] : []),
        ],
        internal: {
          source: `${o.rentalCompany ?? "Compañía sin indicar"}${o.bookingSite ? ` en ${o.bookingSite}` : ""} (Kayak)`,
          url: o.bookingUrl ?? o.searchUrl,
          image: o.carImageUrl,
          otherPrices: [],
          tags: [
            ...(o.freeCancellation && unlimited ? ["flexible"] : []),
            ...(automatic || o.carTypeGroups?.some((g) => /suv/i.test(g)) ? ["superior"] : []),
          ],
        },
      };
    });
  };
}
