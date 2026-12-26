// Hoteles de Booking.com a través de SerpApi: total de la estancia para todo el grupo y régimen incluido.
// Documentación: https://serpapi.com/booking-search-api
import { formatMoney, nightsBetween, round2 } from "./money";
import type { AutoItem, AutoLeg, Board } from "./types";

export interface BookingHotel {
  name?: string;
  link?: string;
  hotel_class?: number;
  rating?: number; // sobre 10
  reviews?: number;
  extracted_price?: number;
  currency?: string;
  extracted_taxes_and_fees?: number;
  rooms?: { name?: string }[];
  meal_plan?: string;
  free_cancellation?: boolean;
  no_prepayment?: boolean;
  sold_out?: boolean;
  thumbnail?: string;
}

const RANK: Record<Board, number> = { breakfast: 1, half: 2, full: 3, all: 4 };
export const BOARD_NAMES: Record<Board, string> = {
  breakfast: "Desayuno incluido", half: "Media pensión", full: "Pensión completa", all: "Todo incluido",
};
// Filtro de Booking para cada régimen. Aun así se comprueba en el texto de cada hotel
const FILTER: Record<Board, string> = { breakfast: "mealplan=1", half: "mealplan=9", full: "mealplan=3", all: "mealplan=4" };

/** Lee el régimen del texto de Booking. Null: no hay comidas incluidas. */
export function readBoard(text: string | undefined): Board | null {
  const t = (text ?? "").toLowerCase();
  if (/todo incluido|all[- ]inclusive/.test(t)) return "all";
  const [breakfast, lunch, dinner] = [/desayuno|breakfast/, /comida|almuerzo|lunch/, /cena|dinner/].map((r) => r.test(t));
  if (/pensi[oó]n completa|full board/.test(t) || (breakfast && lunch && dinner)) return "full";
  if (/media pensi[oó]n|half board/.test(t) || (breakfast && dinner)) return "half";
  return breakfast ? "breakfast" : null;
}

type Search = (params: Record<string, string | number | undefined>) => Promise<{ properties?: unknown[] }>;

export async function bookingHotels(search: Search, leg: AutoLeg, currency: string): Promise<AutoItem[]> {
  const nights = nightsBetween(leg.startDate, leg.endDate);
  const ages = leg.childrenAges?.length === leg.children ? leg.childrenAges : undefined;
  const params = {
    engine: "booking",
    q: leg.destination,
    check_in_date: leg.startDate,
    check_out_date: leg.endDate,
    adults: leg.adults,
    rooms: leg.rooms,
    children: leg.children || undefined,
    children_ages: leg.children ? (ages ?? Array.from({ length: leg.children }, () => 10)).join(",") : undefined,
    hotel_class: leg.minStars ? [2, 3, 4, 5].filter((s) => s >= leg.minStars!).join(",") : undefined,
    property_types: "204", // solo hoteles
    limit: 40,
    currency,
  };
  const read = async (filter?: string) =>
    ((await search({ ...params, nflt: filter })).properties ?? []).filter(
      (h): h is BookingHotel & { name: string; extracted_price: number } => {
        const hotel = h as BookingHotel;
        return Boolean(hotel.name) && (hotel.extracted_price ?? 0) > 0 && !hotel.sold_out && (hotel.currency ?? currency) === currency;
      },
    ).filter((h) => !leg.minStars || !h.hotel_class || h.hotel_class >= leg.minStars);
  const fits = (h: BookingHotel) => !leg.board || RANK[readBoard(h.meal_plan) ?? "breakfast"] >= RANK[leg.board] && readBoard(h.meal_plan) !== null;

  let hotels = await read(leg.board && FILTER[leg.board]);
  let boardFound = hotels.some(fits);
  if (leg.board && !boardFound) {
    hotels = await read();
    boardFound = hotels.some(fits);
  }
  if (boardFound) hotels = hotels.filter(fits);

  return hotels.map((h, i): AutoItem => {
    const taxes = h.extracted_taxes_and_fees ?? 0;
    const total = round2(h.extracted_price + taxes);
    const board = readBoard(h.meal_plan);
    const room = h.rooms?.[0]?.name;
    const rooms = `${leg.rooms} ${leg.rooms === 1 ? "habitación" : "habitaciones"}`;
    return {
      id: `${leg.id}:hotel:${i}`,
      category: "hotels",
      legId: leg.id,
      title: h.name,
      total,
      currency,
      board: board ? BOARD_NAMES[board] : "Solo alojamiento",
      calculation: `${formatMoney(h.extracted_price, currency)} por ${nights} ${nights === 1 ? "noche" : "noches"} y ${rooms}${taxes ? `, más ${formatMoney(taxes, currency)} de tasas` : ""}`,
      details: [
        ...(h.hotel_class ? [{ label: "Categoría", value: `${h.hotel_class} estrellas` }] : []),
        { label: "Estancia", value: `${nights} ${nights === 1 ? "noche" : "noches"}, ${rooms}${room ? ` (${room})` : ""}` },
      ],
      warnings: [
        ...(leg.board && !boardFound ? [`No aparece ningún hotel con ${BOARD_NAMES[leg.board].toLowerCase()} para esas fechas`] : []),
        ...(h.free_cancellation ? [] : ["Sin cancelación gratuita, según Booking"]),
        ...(leg.children && !ages ? ["Faltan edades de menores: calculado con 10 años"] : []),
        ...(leg.accessible ? ["Confirma con el hotel la habitación accesible: Booking no la garantiza en este precio"] : []),
      ],
      internal: {
        source: "Booking.com", url: h.link, image: h.thumbnail, otherPrices: [],
        rating: h.rating, ratingMax: 10, reviews: h.reviews, stars: h.hotel_class,
      },
    };
  });
}
