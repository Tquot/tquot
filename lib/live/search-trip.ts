// Busca todo lo que pide el viaje y elige económica, recomendada y superior. Sin IA y sin datos de ejemplo.
import { chooseActivities, chooseHotels, chooseTransport } from "./choose";
import type { SerpApi } from "./serpapi";
import type { AutoCategory, AutoItem, AutoLeg, AutoRequest, LegResults, Missing, OptionId, TripResults } from "./types";

export interface AutoDeps {
  serpapi: SerpApi;
  /** Trenes con precio. Sin clave de Apify no existe y se avisa. */
  trains?: (leg: AutoLeg, currency: string) => Promise<AutoItem[]>;
  /** Experiencias con precio. Sin clave de Viator se proponen lugares, sin precio. */
  activities?: (leg: AutoLeg, currency: string) => Promise<AutoItem[]>;
  /** Avisa de cada servicio en cuanto termina, para ir pintando el canvas. */
  onResults?: (leg: AutoLeg, section: "transport" | "hotels" | "activities", items: AutoItem[], options: Record<OptionId, AutoItem[]>) => void;
}

type Chosen = Partial<Record<OptionId, AutoItem>>;

const OPTIONS: OptionId[] = ["economica", "recomendada", "superior"];

export async function searchTrip(request: AutoRequest, deps: AutoDeps): Promise<TripResults> {
  validate(request);
  const missing: Missing[] = [];
  let searches = 0;
  const { currency } = request;

  // Si una fuente falla, las demás siguen y se dice qué falta
  async function attempt<T>(leg: AutoLeg, category: AutoCategory, run: () => Promise<T>): Promise<T | null> {
    try {
      return await run();
    } catch (error) {
      console.error(`[cotización automática] ${category}`, (error as Error).message);
      missing.push({ legId: leg.id, category, reason: "La búsqueda ha fallado. Vuelve a intentarlo" });
      return null;
    }
  }

  const legs = await Promise.all(
    request.legs.map(async (leg): Promise<LegResults> => {
      const { want } = request;
      const none = { list: [] as AutoItem[], chosen: {} as Chosen };
      const pick = (chosen: Chosen) =>
        Object.fromEntries(OPTIONS.map((id) => [id, chosen[id] ? [chosen[id]!] : []])) as Record<OptionId, AutoItem[]>;

      const transportTask = (leg.transport === "none" ? Promise.resolve(none) : findTransport(leg)).then((r) => {
        deps.onResults?.(leg, "transport", r.list, pick(r.chosen));
        return r;
      });
      const hotelsTask = (want.hotels && leg.endDate > leg.startDate ? findHotels(leg) : Promise.resolve(none)).then((r) => {
        deps.onResults?.(leg, "hotels", r.list, pick(r.chosen));
        return r;
      });
      const activitiesTask = (want.activities && deps.activities
        ? attempt(leg, "activities", () => deps.activities!(leg, currency))
        : Promise.resolve(null)
      ).then((found) => {
        const list = found ?? [];
        const chosen = chooseActivities(list);
        deps.onResults?.(leg, "activities", list, chosen);
        if (found && !found.length) note(leg, "activities", "No hay experiencias para esas fechas");
        return { list, chosen };
      });

      const [transport, hotels, activities, sights, restaurants] = await Promise.all([
        transportTask,
        hotelsTask,
        activitiesTask,
        want.activities && !deps.activities ? attempt(leg, "activities", () => (searches++, deps.serpapi.sights(leg))) : null,
        want.restaurants ? attempt(leg, "restaurants", () => (searches++, deps.serpapi.restaurants(leg))) : null,
      ]);
      if (want.activities && !deps.activities)
        note(leg, "activities", "Sin precios de experiencias: falta la clave de Viator. Propongo lugares que visitar");
      if (restaurants && !restaurants.length) note(leg, "restaurants", "No he encontrado restaurantes en esa zona");

      return {
        leg,
        transport: transport.list,
        hotels: hotels.list,
        activities: activities.list,
        restaurants: restaurants ?? [],
        sights: sights ?? [],
        options: Object.fromEntries(
          OPTIONS.map((id) => [id, [transport.chosen[id], hotels.chosen[id], ...activities.chosen[id]].filter((i): i is AutoItem => !!i)]),
        ) as Record<OptionId, AutoItem[]>,
      };
    }),
  );

  function note(leg: AutoLeg, category: AutoCategory, reason: string) {
    missing.push({ legId: leg.id, category, reason });
  }

  async function findTransport(leg: AutoLeg): Promise<{ list: AutoItem[]; chosen: Chosen }> {
    const [flights, trains] = await Promise.all([
      leg.transport === "train" ? [] : findFlights(leg),
      leg.transport === "flight" ? [] : findTrains(leg),
    ]);
    // Si se comparan los dos y uno ha salido, que falte el otro no deja la cotización a medias
    if (leg.transport === "any" && (flights.length || trains.length))
      for (let i = missing.length - 1; i >= 0; i--)
        if (missing[i].legId === leg.id && ["flights", "trains"].includes(missing[i].category)) missing.splice(i, 1);

    const chosen = chooseTransport([...flights, ...trains]);
    // Una sola búsqueda de vuelta por vuelo distinto, aunque sirva para varias opciones
    const unique = [...new Set(Object.values(chosen))];
    const completed = new Map(
      await Promise.all(
        unique.map(async (item) =>
          item.category === "trains"
            ? ([item, item] as const)
            : ([item, await attempt(leg, "flights", () => (searches++, deps.serpapi.withReturn(item, leg, currency)))] as const),
        ),
      ),
    );
    const available = [...completed.values()].filter((i): i is AutoItem => !!i).sort((a, b) => a.total - b.total);
    if (!available.length) {
      if (unique.length && !missing.some((m) => m.legId === leg.id && m.category === "flights"))
        note(leg, "flights", "No hay vuelo de vuelta para esas fechas");
      return { list: [], chosen: {} };
    }
    const result: Chosen = {};
    // Si a una opción le falta la vuelta, usa la más barata que sí la tiene
    for (const id of OPTIONS) result[id] = completed.get(chosen[id]!) ?? available[0];
    result.economica = available[0];
    return { list: available, chosen: result };
  }

  async function findFlights(leg: AutoLeg): Promise<AutoItem[]> {
    if (!leg.originAirport || !leg.destinationAirport) {
      note(leg, "flights", "Falta el aeropuerto de salida o de llegada");
      return [];
    }
    const found = await attempt(leg, "flights", () => (searches++, deps.serpapi.outboundFlights(leg, currency)));
    if (found && !found.length) note(leg, "flights", "No hay vuelos para esas fechas");
    return found ?? [];
  }

  async function findTrains(leg: AutoLeg): Promise<AutoItem[]> {
    if (!deps.trains) {
      note(leg, "trains", "Falta la clave de Apify para buscar trenes");
      return [];
    }
    if (!leg.origin) {
      note(leg, "trains", "Falta la ciudad de salida");
      return [];
    }
    const found = await attempt(leg, "trains", () => deps.trains!(leg, currency));
    if (found && !found.length)
      note(leg, "trains", "No hay trenes con precio de ida y vuelta. Solo se leen Renfe y Ouigo, y Renfe con pocas semanas de antelación");
    return found ?? [];
  }

  async function findHotels(leg: AutoLeg): Promise<{ list: AutoItem[]; chosen: Chosen }> {
    const found = await attempt(leg, "hotels", () => (searches++, deps.serpapi.hotels(leg, currency)));
    if (found && !found.length) note(leg, "hotels", "No hay hoteles con precio para esas fechas");
    const chosen = chooseHotels(found ?? []);
    // Las tres elegidas primero y después las mejor valoradas, hasta diez
    const picked = [...new Set(Object.values(chosen))];
    const rest = (found ?? []).filter((h) => !picked.includes(h)).sort((a, b) => (b.internal.rating ?? 0) - (a.internal.rating ?? 0));
    return { list: [...picked, ...rest].slice(0, 10), chosen };
  }

  // Un fallo de la misma categoría y tramo se cuenta una vez
  const seen = new Set<string>();
  return {
    legs,
    missing: missing.filter((m) => {
      const key = `${m.legId}:${m.category}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
    searches,
  };
}

function validate(request: AutoRequest): void {
  const fail = (message: string): never => {
    throw new Error(message);
  };
  if (!request.legs.length) fail("Falta el destino");
  for (const leg of request.legs) {
    if (!leg.destination.trim()) fail("Falta el destino");
    const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
    if (!isDate(leg.startDate) || !isDate(leg.endDate)) fail("Faltan las fechas");
    if (leg.endDate < leg.startDate) fail("La vuelta es anterior a la ida");
    if (!Number.isInteger(leg.adults) || leg.adults < 1) fail("Tiene que viajar al menos una persona adulta");
    if (!Number.isInteger(leg.rooms) || leg.rooms < 1 || leg.rooms > leg.adults) fail("Revisa el número de habitaciones");
  }
}
