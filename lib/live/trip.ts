// Viaje leído de la petición. Va dentro de ParsedTripInput.live y se guarda con la cotización.
// Este archivo lo usan servidor y navegador: aquí no entra ninguna clave.
import { z } from "zod";

const percent = z.number().min(0).max(500);
/** Márgenes que el agente ha puesto en esta cotización. Mandan sobre los de la agencia. */
export const LiveMarginsSchema = z.object({
  vuelos: percent.optional(),
  hoteles: percent.optional(),
  experiencias: percent.optional(),
  transfers: percent.optional(),
});
export type LiveMargins = z.infer<typeof LiveMarginsSchema>;

/** Servicio que pone la agencia con su propia tarifa: seguro, guía, visado... */
export const LiveExtraSchema = z.object({
  kind: z.enum(["seguro", "guia", "traslado", "otro"]),
  title: z.string().trim().min(1).max(200),
  unit: z.number().min(0).max(1_000_000),
  per: z.enum(["total", "persona", "persona_dia"]),
  marginPercent: percent,
});
export type LiveExtra = z.infer<typeof LiveExtraSchema>;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const LiveTripSchema = z.object({
  label: z.string(),
  /** Petición original y cambios pedidos después. Se relee entera en cada cambio. */
  text: z.string().max(20_000),
  margins: LiveMarginsSchema.optional(),
  /** Servicios añadidos a mano. Se recalculan si cambian viajeros o días. */
  extras: z.array(LiveExtraSchema).max(30).optional(),
  want: z.object({ hotels: z.boolean(), activities: z.boolean(), restaurants: z.boolean(), insurance: z.boolean().optional() }),
  legs: z
    .array(
      z.object({
        id: z.string(),
        origin: z.string().optional(),
        originAirport: z.string().regex(/^[A-Z]{3}$/).optional(),
        destination: z.string().min(1),
        destinationCity: z.string().optional(),
        destinationAirport: z.string().regex(/^[A-Z]{3}$/).optional(),
        startDate: isoDate,
        endDate: isoDate,
        adults: z.number().int().min(1).max(50),
        children: z.number().int().min(0).max(30),
        childrenAges: z.array(z.number().int().min(0).max(17)).optional(),
        rooms: z.number().int().min(1).max(50),
        transport: z.enum(["flight", "train", "ferry", "any", "none"]),
        originCountry: z.string().regex(/^[A-Z]{2}$/).optional(),
        destinationCountry: z.string().regex(/^[A-Z]{2}$/).optional(),
        board: z.enum(["breakfast", "half", "full", "all"]).optional(),
        transfers: z.boolean().optional(),
        car: z.boolean().optional(),
        directOnly: z.boolean().optional(),
        minStars: z.number().int().min(2).max(5).optional(),
        accessible: z.boolean().optional(),
        interests: z.array(z.string()).optional(),
        food: z.string().optional(),
      }),
    )
    .min(1)
    .max(5),
});
export type LiveTrip = z.infer<typeof LiveTripSchema>;

export type LivePreset = "economica" | "recomendada" | "superior";

/** Datos de la búsqueda real que acompañan a la cotización. */
export interface LiveQuoteData {
  searchedAt: string;
  /** Ids de los items que forman cada opción. */
  presets: Record<LivePreset, string[]>;
  missing: { legId: string; destination: string; category: string; reason: string }[];
  restaurants: LivePlace[];
  sights: LivePlace[];
}

export interface LivePlace {
  destination: string;
  name: string;
  kind: string;
  priceLevel?: string;
  address?: string;
  rating: number;
  reviews: number;
  phone?: string;
  website?: string;
}
