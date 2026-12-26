// Cotización automática: TQuot busca solo en internet y monta tres opciones.
/** Un tramo del viaje, con SUS fechas y SUS viajeros. */
export interface AutoLeg {
  id: string;
  origin?: string;
  destination: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;
  adults: number;
  children: number;
  rooms: number;
  /** Cómo quiere viajar. "any" compara avión y tren. */
  transport: "flight" | "train" | "ferry" | "any" | "none";
  /** Países ISO de dos letras: dicen qué compañías de tren hay que consultar. */
  originCountry?: string;
  destinationCountry?: string;
  /** Régimen mínimo que pide el cliente. */
  board?: Board;
  transfers?: boolean; // traslados de llegada y de salida
  car?: boolean; // coche de alquiler
  destinationCity?: string; // ciudad con estación, si no es la zona del hotel
  originAirport?: string; // IATA; sin él no se buscan vuelos
  destinationAirport?: string;
  childrenAges?: number[];
  minStars?: number; // 2 a 5
  directOnly?: boolean;
  accessible?: boolean; // viaja alguna persona que necesita alojamiento accesible
  interests?: string[]; // "enoturismo", "museos"
  food?: string; // "marisco", "sin gluten"
}

export type Board = "breakfast" | "half" | "full" | "all";

export interface AutoRequest {
  label: string;
  currency: string;
  legs: AutoLeg[];
  want: { hotels: boolean; activities: boolean; restaurants: boolean; insurance?: boolean };
}

export interface Journey {
  carrier: string;
  number: string;
  date: string; // YYYY-MM-DD
  from: string;
  to: string;
  fromName: string;
  toName: string;
  departure: string; // HH:MM
  arrival: string;
  arrivalDate?: string; // si no llega el mismo día
  minutes: number;
  stops: number;
  layovers: { code: string; name: string; minutes: number }[];
  cabin: string;
}

export type AutoCategory =
  | "flights"
  | "trains"
  | "ferries"
  | "hotels"
  | "activities"
  | "restaurants"
  | "transfers"
  | "cars"
  | "insurance";

/** Resultado de una fuente, ya con el total para todos los viajeros del tramo. */
export interface AutoItem {
  id: string;
  category: AutoCategory;
  legId: string;
  title: string;
  total: number;
  currency: string;
  calculation: string;
  /** Visible para el cliente. */
  details: { label: string; value: string }[];
  /** Régimen tal como se le dice al cliente. Sin él, la fuente no lo indica. */
  board?: string;
  outbound?: Journey;
  inbound?: Journey;
  warnings: string[];
  /** Solo para el agente. */
  internal: {
    source: string;
    url?: string;
    image?: string;
    otherPrices: { source: string; perNight: number }[];
    /** Datos para elegir entre candidatos. */
    minutes?: number;
    stops?: number;
    rating?: number;
    ratingMax?: number; // 5 si no se indica
    reviews?: number;
    stars?: number;
    returnToken?: string;
    tags?: string[]; // rasgos para elegir: "flexible", "superior"
    earlyReturn?: boolean; // la vuelta sale antes de las 10: solo se propone por precio
  };
}

/** Restaurante o lugar de interés: se recomienda, no se cobra. */
export interface Place {
  legId: string;
  name: string;
  kind: string;
  priceLevel?: string;
  address?: string;
  rating: number;
  reviews: number;
  /** Solo para el agente. */
  internal: { phone?: string; website?: string };
}

export type OptionId = "economica" | "recomendada" | "superior";

/** Resultados de un tramo. Las opciones apuntan a elementos de las listas. */
export interface LegResults {
  leg: AutoLeg;
  transport: AutoItem[];
  hotels: AutoItem[];
  activities: AutoItem[];
  restaurants: Place[];
  sights: Place[];
  /** Traslados y coche de alquiler. */
  services: AutoItem[];
  options: Record<OptionId, AutoItem[]>;
}

export interface Missing {
  legId: string;
  category: AutoCategory;
  reason: string;
}

export interface TripResults {
  legs: LegResults[];
  /** Lo pedido que no se ha encontrado. Con algo aquí, la cotización no está completa. */
  missing: Missing[];
  searches: number;
}

/** Pasa un importe a la moneda de la cotización. Falla si no hay tipo de cambio. */
export type Convert = (amount: number, from: string, to: string) => Promise<number>;

/** Hace la llamada HTTP. Separado para poder probar sin red. */
export type FetchJson = (url: string, init?: RequestInit) => Promise<unknown>;
