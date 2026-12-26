import type { Flight, Hotel } from "@/lib/quote-engine/types";
import type { Itinerary } from "@/lib/itinerary/types";
import type { Recommendation } from "@/lib/recommendations/types";
import type { ProviderBlock } from "@/lib/recommendations/providers/types";
import type { QuoteGroup } from "@/lib/quote-engine/types";

export interface PremiumPdfHotel extends Hotel {
  checkIn: string;
  checkOut: string;
  destination?: string;
}

export interface PremiumPdfFlight extends Flight {
  mode?: "flight" | "train" | "ferry";
  returnLeg?: {
    departureDate: string;
    origin: string;
    destination: string;
    departureTime: string;
    arrivalTime: string;
    duration: string;
    stops: number;
    flightNumber: string;
  };
  departureDate?: string;
  name?: string;
  airlineLogoUrl?: string;
  flightNumber?: string;
  departureTime?: string;
  arrivalTime?: string;
  stops?: number;
  cabinClass?: string;
  fareName?: string;
  baggageIncluded?: string;
}

export interface PremiumPdfQuote {
  id: string;
  hotels: PremiumPdfHotel[];
  flights: PremiumPdfFlight[];
  experiences: Array<{
    id: string;
    name: string;
    destination?: string;
    duration?: string;
    price: number;
    currency: string;
    accessibility?: import("@/lib/accessibility/types").AccessibilityInfo<
      import("@/lib/accessibility/types").ExperienceFeatures
    >;
  }>;
  transfers: Array<{
    id: string;
    name: string;
    description?: string;
    destination?: string;
    price: number;
    currency: string;
    accessibility?: import("@/lib/accessibility/types").AccessibilityInfo<
      import("@/lib/accessibility/types").TransferFeatures
    >;
  }>;
  pricing: {
    baseTotal: number;
    margin: number;
    finalTotal: number;
    currency: string;
  };
  recommendations?: Recommendation[];
  externalProviders?: ProviderBlock[];
  itinerary?: Itinerary;
  group?: QuoteGroup;
  /** Restaurantes y lugares: recomendaciones, fuera del precio. */
  places?: { title: string; items: { name: string; detail: string }[] }[];
  /** Cotización con precios de internet: el PDF avisa de que hay que confirmar. */
  live?: boolean;
}
