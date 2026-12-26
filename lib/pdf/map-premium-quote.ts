import { quoteItemToFlight, quoteItemToHotel } from "@/lib/booking-handoff/item-adapters";
import {
  parseHotelContextFromTitle,
  parseHotelNightsFromTitle,
} from "@/lib/hotels/parse-hotel-title";
import type { Quote } from "@/lib/quote-engine/types";
import { itemsForPricing } from "@/lib/quotes/build-quote";
import type {
  PremiumPdfFlight,
  PremiumPdfHotel,
  PremiumPdfQuote,
} from "./premium-types";

function addDaysIso(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

interface QuoteRowMeta {
  departure_date: string;
  return_date: string;
  destination: string;
  origin: string;
}

export function mapSnapshotToPremiumQuote(
  snapshot: Quote,
  meta: QuoteRowMeta,
): PremiumPdfQuote {
  let cursorDate = String(meta.departure_date);
  // Las fotos de Google no llegan al cliente salvo que la agencia lo active
  const livePhotos = process.env.LIVE_CLIENT_PHOTOS === "on";

  const hotels: PremiumPdfHotel[] = itemsForPricing(snapshot.hotels).map(
    (item) => {
      const mapped = quoteItemToHotel(item);
      const ctx = parseHotelContextFromTitle(item.title);
      const nights =
        mapped?.nights ?? parseHotelNightsFromTitle(item.title) ?? 1;
      const checkIn = item.stay?.checkIn ?? cursorDate;
      const checkOut = item.stay?.checkOut ?? addDaysIso(checkIn, nights);
      cursorDate = checkOut;

      const base = mapped ?? {
        id: item.id,
        legId: "leg-1",
        name: ctx.name || item.title,
        netPrice: Math.round(item.price / Math.max(1, nights)),
        currency: item.currency ?? "EUR",
        nights,
        stars: ctx.stars ? Number.parseInt(ctx.stars, 10) || 0 : 0,
        provider: "hotelbeds" as const,
        fetchedAt: new Date().toISOString(),
      };

      return {
        ...base,
        name: base.name,
        imageUrl:
          item.agentInfo && !livePhotos
            ? undefined
            : (item.imageUrl ?? base.imageUrl),
        description: item.description ?? base.description,
        // El precio de internet no indica régimen: mejor nada que un dato falso
        boardCode: base.boardCode ?? (item.agentInfo ? undefined : "RO"),
        checkIn,
        checkOut,
        destination: ctx.location ?? meta.destination,
      } satisfies PremiumPdfHotel;
    },
  );

  const flights: PremiumPdfFlight[] = itemsForPricing(snapshot.flights).map(
    (item) => {
      const mapped = quoteItemToFlight(item);
      const fd = item.flightDetails;
      // El cliente lee ciudades, no códigos de aeropuerto: "Compañía · Madrid → Córdoba · ida y vuelta"
      const cities = item.agentInfo ? item.title.split(" · ").at(-2)?.split(" → ") : undefined;
      return {
        id: item.id,
        legId: mapped?.legId ?? "leg-1",
        carrier: mapped?.carrier ?? item.provider.slice(0, 2).toUpperCase(),
        carrierName: mapped?.carrierName ?? fd?.airline ?? item.provider,
        // El PDF del agente lo muestra como "Neto"; el del cliente no lo muestra
        price: item.price,
        currency: item.currency ?? "EUR",
        origin: cities?.[0] ?? mapped?.origin ?? fd?.originIata ?? meta.origin,
        destination:
          cities?.[1] ?? mapped?.destination ?? fd?.destinationIata ?? meta.destination,
        departureDate: fd?.departureDate ?? String(meta.departure_date),
        name: item.title,
        slices: mapped?.slices,
        // Rich fields available for PDF consumers / future FlightBlockPdf
        airlineLogoUrl: fd?.airlineLogoUrl,
        flightNumber: fd?.flightNumber,
        departureTime: fd?.departureTime,
        arrivalTime: fd?.arrivalTime,
        duration: fd?.duration,
        stops: fd?.stops,
        cabinClass: fd?.cabinClass,
        fareName: fd?.fareName,
        baggageIncluded: item.agentInfo ? undefined : fd?.baggageIncluded,
        mode: fd?.mode,
        ...(fd?.returnDetails
          ? {
              returnLeg: {
                departureDate: fd.returnDetails.departureDate,
                origin: fd.returnDetails.originIata,
                destination: fd.returnDetails.destinationIata,
                departureTime: fd.returnDetails.departureTime,
                arrivalTime: fd.returnDetails.arrivalTime,
                duration: fd.returnDetails.duration,
                stops: fd.returnDetails.stops,
                flightNumber: fd.returnDetails.flightNumber,
              },
            }
          : {}),
      };
    },
  );

  const experiences = itemsForPricing(snapshot.experiences).map((item) => ({
    id: item.id,
    name: item.title,
    destination: meta.destination,
    duration: item.description ?? undefined,
    price: item.finalPrice,
    currency: item.currency ?? snapshot.pricing.currency,
  }));

  const transfers = itemsForPricing(snapshot.transfers).map((item) => ({
    id: item.id,
    name: item.title,
    description: item.description,
    destination: meta.destination,
    price: item.finalPrice,
    currency: item.currency ?? snapshot.pricing.currency,
  }));

  return {
    id: snapshot.id,
    hotels,
    flights,
    experiences,
    transfers,
    pricing: snapshot.pricing,
    recommendations: snapshot.recommendations,
    externalProviders: snapshot.externalProviders,
    itinerary: snapshot.itinerary,
    group: snapshot.group,
    ...(snapshot.live
      ? {
          live: true,
          places: [
            { title: "Lugares que visitar", list: snapshot.live.sights },
            { title: "Dónde comer", list: snapshot.live.restaurants },
          ]
            .filter((g) => g.list.length > 0)
            .map((g) => ({
              title: g.title,
              items: g.list.map((p) => ({
                name: p.name,
                detail: [p.destination, p.kind, p.priceLevel, p.address].filter(Boolean).join(" · "),
              })),
            })),
        }
      : {}),
  };
}
