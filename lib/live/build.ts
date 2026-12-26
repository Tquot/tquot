// Construye la cotización de TQuot con precios reales. No existe camino a datos de ejemplo.
import type { BuildEvent, QuoteSection } from "@/lib/quote-conversation/types";
import {
  applyItemMargin,
  getMarginPercent,
  marginCategoryForItemType,
  syncQuotePricing,
  type AgencyMargins,
  type Quote,
  type QuoteItem,
  type QuoteItemFlightDetails,
} from "@/lib/quotes/build-quote";
import { nightsBetween } from "./money";
import { searchTrip, type AutoDeps } from "./search-trip";
import { toExtraItem } from "./extras";
import type { LivePreset, LiveTrip } from "./trip";
import type { AutoItem, AutoLeg, Journey, OptionId, Place } from "./types";

interface BuildLiveOptions {
  deps: AutoDeps;
  margins?: AgencyMargins;
  /** Moneda en que la agencia escribe sus tarifas. */
  baseCurrency?: string;
  onEvent?: (event: BuildEvent) => void;
  now?: () => Date;
}

const DEFAULT_OPTION: OptionId = "recomendada";
const SECTION = { transport: "flights", hotels: "hotels", activities: "experiences", services: "transfers" } as const satisfies Record<string, QuoteSection>;

export async function buildLiveQuote(trip: LiveTrip, options: BuildLiveOptions): Promise<Quote> {
  const { deps, onEvent = () => {} } = options;
  const own = Object.fromEntries(Object.entries(trip.margins ?? {}).filter(([, percent]) => percent !== undefined));
  const margins: AgencyMargins = { ...options.margins, ...own };
  const now = options.now ?? (() => new Date());
  const searchedAt = now().toISOString();
  const emit = (event: BuildEvent) => onEvent(event);

  for (const leg of trip.legs) {
    if (leg.transport !== "none") emit({ type: "section.started", section: "flights", legId: leg.id, ts: Date.now() });
    if (trip.want.hotels) emit({ type: "section.started", section: "hotels", legId: leg.id, ts: Date.now() });
    if (leg.transfers || leg.car) emit({ type: "section.started", section: "transfers", legId: leg.id, ts: Date.now() });
    if (trip.want.activities) emit({ type: "section.started", section: "experiences", legId: leg.id, ts: Date.now() });
  }

  const results = await searchTrip(
    { label: trip.label, currency: "EUR", legs: trip.legs, want: trip.want },
    {
      ...deps,
      onResults: (leg, section, items, chosen) => {
        if (!items.length) return;
        emit({
          type: "section.done",
          section: SECTION[section],
          legId: leg.id,
          results: items.map((i) => toQuoteItem(i, leg, searchedAt, chosen[DEFAULT_OPTION].includes(i))),
          ts: Date.now(),
        });
      },
    },
  );

  const all = results.legs.flatMap(({ leg, transport, hotels, activities, services, options: chosen }) =>
    [...transport, ...hotels, ...activities, ...services].map((i) => toQuoteItem(i, leg, searchedAt, chosen[DEFAULT_OPTION].includes(i))),
  );
  const ofType = (type: QuoteItem["type"]) => all.filter((i) => i.type === type);
  const presets = Object.fromEntries(
    (["economica", "recomendada", "superior"] as const).map((id) => [id, results.legs.flatMap((l) => l.options[id].map((i) => itemId(i)))]),
  ) as Record<LivePreset, string[]>;

  const start = trip.legs.map((l) => l.startDate).sort()[0];
  const end = trip.legs.map((l) => l.endDate).sort().at(-1)!;
  const adults = Math.max(...trip.legs.map((l) => l.adults));
  const children = Math.max(...trip.legs.map((l) => l.children));
  const destinationOf = (legId: string) => trip.legs.find((l) => l.id === legId)?.destination ?? "";

  const passengers = { adults, children, total: adults + children };
  const extras = (trip.extras ?? []).map((e, i) => toExtraItem(e, i, passengers.total, nightsBetween(start, end) + 1, options.baseCurrency));

  const quote: Quote = {
    id: `quote-${now().getTime()}`,
    summary: {
      route: trip.legs.map((l) => (l.origin ? `${l.origin} → ${l.destination}` : l.destination)).join(" · "),
      durationDays: nightsBetween(start, end) + 1,
      passengers,
    },
    flights: ofType("flight"),
    transfers: [...ofType("transfer"), ...extras],
    hotels: ofType("hotel"),
    experiences: ofType("experience"),
    pricing: { baseTotal: 0, margin: 0, finalTotal: 0, currency: "EUR" },
    _meta: { flightsSource: "real", hotelsSource: "real", experiencesSource: "real", transfersSource: "real" },
    live: {
      searchedAt,
      presets,
      missing: [
        ...results.missing.map((m) => ({ ...m, destination: destinationOf(m.legId) })),
        ...(trip.want.insurance
          ? [{ legId: "viaje", destination: "Seguro", category: "insurance", reason: "Lo pide el cliente. Pon tu tarifa en «Añadir servicio»" }]
          : []),
      ],
      restaurants: results.legs.flatMap((l) => l.restaurants.map((p) => toPlace(p, l.leg))),
      sights: results.legs.flatMap((l) => l.sights.map((p) => toPlace(p, l.leg))),
    },
  };

  syncQuotePricing(quote);
  for (const item of all) {
    applyItemMargin(item, getMarginPercent(quote.pricing.baseTotal, margins, marginCategoryForItemType(item.type) ?? undefined));
  }
  syncQuotePricing(quote);
  return quote;
}

/** Los prefijos son los que TQuot usa para saber qué se puede elegir y qué se excluye entre sí. */
function itemId(i: AutoItem): string {
  const suffix = i.id.replace(/[^\w-]+/g, "-");
  if (i.category === "hotels") return `hotel-live-${suffix}`;
  if (i.category === "activities") return `exp-live-${suffix}`;
  if (i.category === "transfers" || i.category === "cars") return `transfer-live-${suffix}`;
  return `flight-out-${suffix}`;
}

function toQuoteItem(i: AutoItem, leg: AutoLeg, searchedAt: string, selected: boolean): QuoteItem {
  const { internal } = i;
  const base = {
    id: itemId(i),
    legId: i.legId,
    price: i.total,
    markup: 0,
    finalPrice: i.total,
    source: "api" as const,
    currency: i.currency,
    alternative: !selected,
    agentInfo: {
      calculation: i.calculation,
      warnings: i.warnings,
      source: internal.source,
      ...(internal.url ? { url: internal.url } : {}),
      ...(internal.rating ? { rating: internal.rating, ratingMax: internal.ratingMax, reviews: internal.reviews } : {}),
      otherPrices: internal.otherPrices,
      searchedAt,
    },
  };

  if (i.category === "hotels") {
    const nights = nightsBetween(leg.startDate, leg.endDate);
    const stars = internal.stars ? `${internal.stars}★ · ` : "";
    return {
      ...base,
      type: "hotel",
      // El PDF y las tarjetas leen noches, estrellas y zona de este formato
      title: `${i.title} — ${nights} ${nights === 1 ? "noche" : "noches"} · ${stars}${leg.destination}`,
      provider: leg.destination,
      ...(i.board ? { board: i.board } : {}),
      description: [
        i.details.find((d) => d.label === "Estancia")?.value,
        i.board,
        ...i.details.filter((d) => d.label === "Servicios").map((d) => `Servicios: ${d.value}`),
      ].filter(Boolean).join(". "),
      ...(internal.image ? { imageUrl: internal.image } : {}),
      stay: { checkIn: leg.startDate, checkOut: leg.endDate },
    };
  }
  if (i.category === "activities") {
    return {
      ...base,
      type: "experience",
      title: i.title,
      provider: leg.destination,
      description: i.details.map((d) => `${d.label} ${d.value}`).join(". "),
      ...(internal.image ? { imageUrl: internal.image } : {}),
    };
  }
  if (i.category === "transfers" || i.category === "cars") {
    return {
      ...base,
      type: "transfer",
      choice: `${leg.id}:${i.category}`,
      title: i.title,
      provider: leg.destination,
      description: i.details.map((d) => `${d.label}: ${d.value}`).join(". "),
    };
  }
  const mode = i.category === "trains" ? "train" : i.category === "ferries" ? "ferry" : "flight";
  const people = leg.adults + leg.children;
  return {
    ...base,
    type: "flight",
    title: `${i.title} · ${leg.origin ?? i.outbound!.fromName} → ${leg.destination} · ida y vuelta`,
    provider: i.title,
    description: i.details.map((d) => `${d.label}: ${d.value}`).join(". "),
    flightDetails: {
      ...toFlightDetails(i.outbound!, i.total, mode, people, mode === "flight" ? (internal.image ?? "") : ""),
      ...(i.inbound ? { returnDetails: toFlightDetails(i.inbound, 0, mode, people, "") } : {}),
    },
  };
}

function toFlightDetails(j: Journey, total: number, mode: "flight" | "train" | "ferry", people: number, logo: string): QuoteItemFlightDetails {
  const [y, m, d] = j.date.split("-");
  const duration = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return {
    mode,
    passengerCount: people,
    departureDate: `${d}/${m}/${y}`,
    departureTime: j.departure,
    arrivalTime: j.arrival,
    duration: duration(j.minutes),
    originIata: j.from,
    destinationIata: j.to,
    originCity: j.fromName,
    destinationCity: j.toName,
    airline: j.carrier,
    airlineLogoUrl: logo,
    flightNumber: j.number,
    cabinClass: j.cabin === "Economy" ? "Turista" : j.cabin,
    baggageIncluded: mode === "flight" ? "Equipaje por confirmar" : "",
    layovers: j.layovers.map((l) => ({ airport: l.name, iata: l.code, duration: duration(l.minutes) })),
    stops: j.stops,
    priceNumeric: total,
  };
}

function toPlace(p: Place, leg: AutoLeg) {
  return {
    destination: leg.destination,
    name: p.name,
    kind: p.kind,
    rating: p.rating,
    reviews: p.reviews,
    ...(p.priceLevel ? { priceLevel: p.priceLevel } : {}),
    ...(p.address ? { address: p.address } : {}),
    ...(p.internal.phone ? { phone: p.internal.phone } : {}),
    ...(p.internal.website ? { website: p.internal.website } : {}),
  };
}
