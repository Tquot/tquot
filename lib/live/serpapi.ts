// Google Flights y Google Hotels a través de SerpApi. No interviene ningún modelo de IA.
// Documentación: https://serpapi.com/google-flights-api y https://serpapi.com/google-hotels-api
import { bookingHotels } from "./booking";
import { formatMoney, nightsBetween, round2 } from "./money";
import type { AutoItem, AutoLeg, FetchJson, Journey, Place } from "./types";

const MAX_PASSENGERS = 9; // tope de Google Flights por búsqueda
const DEFAULT_CHILD_AGE = 8;

// Solo los campos que se usan de cada respuesta. Todos pueden faltar: se comprueba antes de usarlos.
interface GoogleStop { id: string; name: string; time: string }
interface GoogleSegment {
  departure_airport: GoogleStop;
  arrival_airport: GoogleStop;
  airline: string;
  flight_number: string;
  travel_class?: string;
}
interface GoogleFlight {
  flights: GoogleSegment[];
  layovers?: { id: string; name?: string; duration?: number }[];
  total_duration: number;
  price?: number;
  airline_logo?: string;
  departure_token?: string;
}
interface GoogleRate { extracted_lowest?: number }
interface GoogleHotel {
  name?: string;
  link?: string;
  total_rate?: GoogleRate;
  rate_per_night?: GoogleRate;
  prices?: { source?: string; rate_per_night?: GoogleRate }[];
  amenities?: string[];
  images?: { thumbnail?: string; original_image?: string }[];
  overall_rating?: number;
  reviews?: number;
  extracted_hotel_class?: number;
}
interface GooglePlace {
  title?: string;
  type?: string;
  price?: string;
  address?: string;
  rating?: number;
  reviews?: number;
  phone?: string;
  website?: string;
}
interface GoogleResponse {
  error?: string;
  search_metadata?: { google_flights_url?: string };
  best_flights?: GoogleFlight[];
  other_flights?: GoogleFlight[];
  properties?: GoogleHotel[];
  local_results?: GooglePlace[];
}

type PricedFlight = GoogleFlight & { price: number };
const pricedFlights = (data: GoogleResponse): PricedFlight[] =>
  [...(data.best_flights ?? []), ...(data.other_flights ?? [])].filter(
    (f): f is PricedFlight => typeof f.price === "number" && f.price > 0 && Boolean(f.flights?.length),
  );

export interface SerpApi {
  outboundFlights(leg: AutoLeg, currency: string): Promise<AutoItem[]>;
  withReturn(item: AutoItem, leg: AutoLeg, currency: string): Promise<AutoItem | null>;
  hotels(leg: AutoLeg, currency: string): Promise<AutoItem[]>;
  restaurants(leg: AutoLeg): Promise<Place[]>;
  sights(leg: AutoLeg): Promise<Place[]>;
}

export function createSerpApi(apiKey: string, fetchJson: FetchJson): SerpApi {
  async function search(params: Record<string, string | number | undefined>) {
    const url = new URL("https://serpapi.com/search.json");
    for (const [name, value] of Object.entries({ hl: "es", gl: "es", ...params, api_key: apiKey }))
      if (value !== undefined && value !== "") url.searchParams.set(name, String(value));
    const data = (await fetchJson(url.toString())) as GoogleResponse;
    // SerpApi avisa de "sin resultados" en el campo error: eso no es un fallo
    if (data.error && !/hasn't returned any results/i.test(data.error)) throw new Error(`SerpApi: ${data.error}`);
    return data;
  }

  function flightParams(leg: AutoLeg, currency: string) {
    const people = leg.adults + leg.children;
    const over = people > MAX_PASSENGERS;
    return {
      engine: "google_flights",
      departure_id: leg.originAirport,
      arrival_id: leg.destinationAirport,
      type: 1,
      outbound_date: leg.startDate,
      return_date: leg.endDate,
      adults: over ? MAX_PASSENGERS : leg.adults,
      children: over ? undefined : leg.children || undefined,
      stops: leg.directOnly ? 1 : undefined,
      currency,
    };
  }

  /** Google da el precio de ida y vuelta para todos los pasajeros buscados. */
  function partyPrice(price: number, leg: AutoLeg, currency: string) {
    const people = leg.adults + leg.children;
    const label = `${people} ${people === 1 ? "pasajero" : "pasajeros"}, ida y vuelta`;
    const infants = leg.childrenAges?.some((age) => age < 2) ? ["Viaja algún bebé: confirma su tarifa con la aerolínea"] : [];
    if (people <= MAX_PASSENGERS) return { total: round2(price), calculation: `${formatMoney(price, currency)} para ${label}`, warnings: infants };
    const total = round2((price / MAX_PASSENGERS) * people);
    return {
      total,
      calculation: `${formatMoney(price, currency)} para ${MAX_PASSENGERS}, llevado a ${label}`,
      warnings: [`Precio calculado a partir de ${MAX_PASSENGERS} plazas. Pide tarifa de grupo`, ...infants],
    };
  }

  /** Google Maps: los mejor valorados con opiniones suficientes. No da precios por persona cerrados. */
  async function places(leg: AutoLeg, q: string, minReviews: number, limit: number): Promise<Place[]> {
    const data = await search({ engine: "google_maps", type: "search", q });
    const all = (data.local_results ?? []).filter(
      (p): p is GooglePlace & { title: string; rating: number } => Boolean(p.title && p.rating),
    );
    const known = all.filter((p) => p.rating >= 4 && (p.reviews ?? 0) >= minReviews);
    return (known.length >= 3 ? known : all)
      // Una nota alta con muchas opiniones vale más que un 5 con diez
      .sort((a, b) => score(b) - score(a))
      .slice(0, limit)
      .map((p): Place => ({
        legId: leg.id,
        name: p.title,
        kind: p.type ?? "",
        priceLevel: p.price,
        address: p.address,
        rating: p.rating,
        reviews: p.reviews ?? 0,
        internal: { phone: p.phone, website: p.website },
      }));
  }
  const score = (p: GooglePlace) => (p.rating ?? 0) + Math.log10((p.reviews ?? 0) + 1) * 0.15;

  return {
    restaurants: (leg) => places(leg, `restaurantes ${leg.food ?? ""} en ${leg.destination}`.replace(/\s+/g, " "), 100, 5),
    sights: (leg) => places(leg, `${leg.interests?.join(", ") || "qué visitar"} en ${leg.destination}`, 100, 5),

    async outboundFlights(leg, currency) {
      const data = await search(flightParams(leg, currency));
      return pricedFlights(data)
        .map((f, i): AutoItem => ({
          id: `${leg.id}:vuelo:${i}`,
          category: "flights",
          legId: leg.id,
          title: airlines(f),
          currency,
          ...partyPrice(f.price, leg, currency),
          details: [{ label: "Ida", value: describe(f) }],
          outbound: journey(f),
          internal: {
            source: "Google Flights",
            url: data.search_metadata?.google_flights_url,
            image: f.airline_logo,
            otherPrices: [],
            minutes: f.total_duration,
            stops: f.flights.length - 1,
            returnToken: f.departure_token,
          },
        }));
    },

    async withReturn(item, leg, currency) {
      if (!item.internal.returnToken) return null;
      const data = await search({ ...flightParams(leg, currency), departure_token: item.internal.returnToken });
      const options = pricedFlights(data)
        .sort((a, b) => a.price - b.price || a.total_duration - b.total_duration);
      // Por un 10 % más, mejor volver desde mediodía que perder el último día
      const hour = (f: GoogleFlight) => f.flights[0].departure_airport.time.split(" ")[1]?.padStart(5, "0") ?? "";
      const back = options.find((f) => hour(f) >= "12:00" && f.price <= options[0].price * 1.1) ?? options[0];
      if (!back) return null;
      return {
        ...item,
        // El precio definitivo es el que sale al elegir la vuelta
        ...partyPrice(back.price, leg, currency),
        title: airlines(back) === item.title ? item.title : `${item.title} y ${airlines(back)}`,
        details: [...item.details, { label: "Vuelta", value: describe(back) }],
        inbound: journey(back),
        internal: { ...item.internal, returnToken: undefined },
      };
    },

    async hotels(leg, currency) {
      // Booking da el total del grupo y el régimen. Google queda de reserva
      try {
        const found = await bookingHotels(search, leg, currency);
        if (found.length) return found;
      } catch (error) {
        console.error("[hoteles]", (error as Error).message);
      }
      return googleHotels(leg, currency);
    },
  };

  async function googleHotels(leg: AutoLeg, currency: string): Promise<AutoItem[]> {
      const nights = nightsBetween(leg.startDate, leg.endDate);
      // Google da el precio de una habitación: se busca la ocupación de una y se multiplica
      const adults = Math.ceil(leg.adults / leg.rooms);
      const children = Math.ceil(leg.children / leg.rooms);
      const ages = Array.from({ length: children }, (_, i) => Math.max(1, leg.childrenAges?.[i] ?? DEFAULT_CHILD_AGE));
      const stars = leg.minStars ? [2, 3, 4, 5].filter((s) => s >= leg.minStars!).join(",") : undefined;
      const data = await search({
        engine: "google_hotels",
        q: `Hoteles en ${leg.destination}`,
        check_in_date: leg.startDate,
        check_out_date: leg.endDate,
        adults,
        children: children || undefined,
        children_ages: children ? ages.join(",") : undefined,
        hotel_class: stars,
        currency,
      });
      const shared: string[] = [];
      if (leg.children && (leg.childrenAges?.length ?? 0) < leg.children)
        shared.push(`Faltan edades de menores: calculado con ${DEFAULT_CHILD_AGE} años`);

      return (data.properties ?? [])
        .flatMap((p, i): AutoItem[] => {
          const perRoom = p.total_rate?.extracted_lowest ?? 0;
          if (!p.name || perRoom <= 0) return [];
          if (leg.minStars && p.extracted_hotel_class && p.extracted_hotel_class < leg.minStars) return [];
          const perNight = p.rate_per_night?.extracted_lowest;
          const warnings = ["El precio no indica el régimen: compruébalo en la web", ...shared];
          // El total y el precio por noche tienen que cuadrar; si no, lo mira una persona
          if (perNight && Math.abs(perNight * nights - perRoom) > Math.max(nights, perRoom * 0.03))
            warnings.push("El total y el precio por noche no cuadran: compruébalo en la web");
          const amenities: string[] = p.amenities ?? [];
          // Lo que Google diga de accesibilidad no llega al cliente sin que lo confirme el hotel
          const isAccess = (a: string) => /accesib|accessib/i.test(a);
          const access = amenities.filter(isAccess);
          const services = amenities.filter((a) => !isAccess(a)).slice(0, 6);
          if (leg.accessible)
            warnings.push(access.length ? "Accesibilidad según Google: confírmala con el hotel" : "Sin datos de accesibilidad: confírmala con el hotel");
          return [{
            id: `${leg.id}:hotel:${i}`,
            category: "hotels",
            legId: leg.id,
            title: p.name,
            total: round2(perRoom * leg.rooms),
            currency,
            calculation: `${formatMoney(perRoom, currency)} por habitación, ${nights} ${nights === 1 ? "noche" : "noches"} × ${leg.rooms} ${leg.rooms === 1 ? "habitación" : "habitaciones"}`,
            details: [
              ...(p.extracted_hotel_class ? [{ label: "Categoría", value: `${p.extracted_hotel_class} estrellas` }] : []),
              { label: "Estancia", value: `${nights} ${nights === 1 ? "noche" : "noches"}, ${leg.rooms} ${leg.rooms === 1 ? "habitación" : "habitaciones"}` },
              ...(services.length ? [{ label: "Servicios", value: services.join(", ") }] : []),
            ],
            warnings,
            internal: {
              source: p.prices?.[0]?.source ?? "Google Hotels",
              url: p.link,
              image: p.images?.[0]?.original_image ?? p.images?.[0]?.thumbnail,
              otherPrices: (p.prices ?? [])
                .map((x) => ({ source: x.source ?? "", perNight: x.rate_per_night?.extracted_lowest ?? 0 }))
                .filter((x) => x.source && x.perNight > 0)
                .slice(0, 5),
              rating: p.overall_rating,
              reviews: p.reviews,
              stars: p.extracted_hotel_class,
            },
          }];
        });
  }
}

function airlines(f: GoogleFlight): string {
  return [...new Set(f.flights.map((s) => s.airline))].join(" + ");
}

/** El trayecto con cada dato por separado, para la tabla del canvas y el PDF. */
function journey(f: GoogleFlight): Journey {
  const first = f.flights[0];
  const last = f.flights[f.flights.length - 1];
  return {
    carrier: airlines(f),
    number: f.flights.map((s) => s.flight_number).join(", "),
    date: first.departure_airport.time.split(" ")[0],
    from: first.departure_airport.id,
    to: last.arrival_airport.id,
    fromName: first.departure_airport.name,
    toName: last.arrival_airport.name,
    departure: first.departure_airport.time.split(" ")[1],
    arrival: last.arrival_airport.time.split(" ")[1],
    arrivalDate: last.arrival_airport.time.split(" ")[0],
    minutes: f.total_duration,
    stops: f.flights.length - 1,
    layovers: (f.layovers ?? []).map((l) => ({ code: l.id, name: l.name ?? l.id, minutes: l.duration ?? 0 })),
    cabin: first.travel_class ?? "",
  };
}

function describe(f: GoogleFlight): string {
  const first = f.flights[0];
  const last = f.flights[f.flights.length - 1];
  const stops = f.flights.length - 1;
  const time = (value: string) => value.split(" ")[1];
  const [y, m, d] = first.departure_airport.time.split(" ")[0].split("-");
  const nextDay = first.departure_airport.time.split(" ")[0] !== last.arrival_airport.time.split(" ")[0];
  const via = (f.layovers ?? []).map((l) => l.id).join(", ");
  const hours = `${Math.floor(f.total_duration / 60)} h ${f.total_duration % 60} min`;
  return [
    `${d}/${m}/${y}`,
    `${first.departure_airport.id} ${time(first.departure_airport.time)} a ${last.arrival_airport.id} ${time(last.arrival_airport.time)}${nextDay ? " (llega otro día)" : ""}`,
    stops === 0 ? "directo" : `${stops} ${stops === 1 ? "escala" : "escalas"}${via ? ` en ${via}` : ""}`,
    hours,
    f.flights.map((s) => s.flight_number).join(", "),
  ].join(" · ");
}
