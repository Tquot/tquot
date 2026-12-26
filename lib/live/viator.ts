// Actividades de Viator (acceso básico de afiliado, gratuito). Opcional: sin clave no se buscan.
// Primero busca; después pide el calendario de las mejores y calcula el precio del día para el grupo.
import { formatMoney, round2 } from "./money";
import type { AutoItem, AutoLeg, Convert, FetchJson } from "./types";

const API = "https://api.viator.com/partner";
const DETAILED = 5; // calendarios que se consultan por destino

interface ViatorProduct {
  productCode?: string;
  title: string;
  productUrl?: string;
  pricing?: { summary?: { fromPrice?: number }; currency?: string };
  reviews?: { combinedAverageRating?: number; totalReviews?: number };
  images?: { variants?: { url: string; width: number }[] }[];
}

interface PriceDetail {
  pricingPackageType?: string;
  minTravelers?: number;
  maxTravelers?: number;
  ageBand?: string;
  price?: {
    original?: { recommendedRetailPrice?: number };
    special?: { recommendedRetailPrice?: number; offerStartDate?: string; offerEndDate?: string; travelStartDate?: string; travelEndDate?: string };
  };
}

interface Schedule {
  currency?: string;
  bookableItems?: {
    seasons?: {
      startDate?: string;
      endDate?: string;
      pricingRecords?: {
        daysOfWeek?: string[];
        pricingDetails?: PriceDetail[];
        timedEntries?: { startTime?: string; unavailableDates?: { date: string }[]; pricingDetails?: PriceDetail[] }[];
      }[];
    }[];
  }[];
  summary?: { extraChargesSummary?: { extraCharges?: number } };
}

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

/** Días en que conviene proponerla: primero los centrales, después llegada y salida. */
function candidateDays(start: string, end: string): string[] {
  const days: string[] = [];
  for (let t = Date.parse(start); t <= Date.parse(end) && days.length < 60; t += 86_400_000) days.push(new Date(t).toISOString().slice(0, 10));
  return days.length > 2 ? [...days.slice(1, -1), days[0], days[days.length - 1]] : days;
}

/** Precio del grupo ese día, con tarifas por edad y por tamaño de grupo. Null si no se puede calcular. */
export function groupPrice(details: PriceDetail[], adults: number, children: number, date: string, today: string): number | null {
  const people = adults + children;
  const amount = (d: PriceDetail) => {
    const s = d.price?.special;
    const valid = s?.recommendedRetailPrice && (!s.offerStartDate || s.offerStartDate <= today) && (!s.offerEndDate || s.offerEndDate >= today)
      && (!s.travelStartDate || s.travelStartDate <= date) && (!s.travelEndDate || s.travelEndDate >= date);
    return (valid ? s!.recommendedRetailPrice : d.price?.original?.recommendedRetailPrice) ?? 0;
  };
  const unit = details.filter((d) => d.pricingPackageType === "UNIT" && amount(d) > 0 && (d.maxTravelers ?? Infinity) >= people);
  if (unit.length) return Math.min(...unit.map(amount));

  const band = (name: string) =>
    details.find((d) => d.ageBand === name && amount(d) > 0 && (d.minTravelers ?? 1) <= people && (d.maxTravelers ?? Infinity) >= people);
  const adult = band("ADULT") ?? band("TRAVELER");
  if (!adult) return null;
  return amount(adult) * adults + amount(band("CHILD") ?? adult) * children;
}

/** El primer día con plazas en el viaje y la salida más barata de ese día. */
export function findSlot(schedule: Schedule, leg: AutoLeg, today: string): { date: string; time?: string; price: number } | null {
  for (const date of candidateDays(leg.startDate, leg.endDate)) {
    const weekday = DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
    let best: { date: string; time?: string; price: number } | null = null;
    for (const season of (schedule.bookableItems ?? []).flatMap((b) => b.seasons ?? [])) {
      if ((season.startDate && season.startDate > date) || (season.endDate && season.endDate < date)) continue;
      for (const record of season.pricingRecords ?? []) {
        if (record.daysOfWeek?.length && !record.daysOfWeek.includes(weekday)) continue;
        for (const entry of record.timedEntries?.length ? record.timedEntries : [{ startTime: undefined, unavailableDates: [], pricingDetails: undefined }]) {
          if (entry.unavailableDates?.some((u) => u.date === date)) continue;
          const price = groupPrice(entry.pricingDetails ?? record.pricingDetails ?? [], leg.adults, leg.children, date, today);
          if (price && (!best || price < best.price)) best = { date, time: entry.startTime, price };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

export function createViator(apiKey: string, fetchJson: FetchJson, convert: Convert, now: () => Date = () => new Date()) {
  const headers = { "exp-api-key": apiKey, Accept: "application/json;version=2.0", "Accept-Language": "es-ES", "Content-Type": "application/json" };

  return async (leg: AutoLeg, currency: string): Promise<AutoItem[]> => {
    const data = (await fetchJson(`${API}/search/freetext`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        searchTerm: [leg.interests?.join(" "), leg.destination].filter(Boolean).join(" "),
        searchTypes: [{ searchType: "PRODUCTS", pagination: { start: 1, count: 12 } }],
        productFiltering: { dateRange: { from: leg.startDate, to: leg.endDate }, includeAutomaticTranslations: true },
        currency,
      }),
    })) as { products?: { results?: ViatorProduct[] } };

    const people = leg.adults + leg.children;
    const forWhom = { label: "Para", value: `${people} ${people === 1 ? "persona" : "personas"}` };
    const found = (data.products?.results ?? []).filter((p) => (p.pricing?.summary?.fromPrice ?? 0) > 0);
    const worth = (p: ViatorProduct) => (p.reviews?.combinedAverageRating ?? 0) + Math.log10((p.reviews?.totalReviews ?? 0) + 1) * 0.3;
    const top = [...found].sort((a, b) => worth(b) - worth(a)).slice(0, DETAILED);
    const today = now().toISOString().slice(0, 10);

    const read = await Promise.all(
      top.map(async (p, i): Promise<AutoItem | "full" | null> => {
        if (!p.productCode) return null;
        try {
          const schedule = (await fetchJson(`${API}/availability/schedules/${encodeURIComponent(p.productCode)}`, { headers })) as Schedule;
          if (!schedule.bookableItems) return null;
          const slot = findSlot(schedule, leg, today);
          if (!slot) return "full";
          const total = round2(await convert(slot.price, schedule.currency ?? currency, currency));
          const day = slot.date.split("-").reverse().join("/");
          return {
            ...base(p, i),
            total,
            calculation: `${formatMoney(total, currency)} para ${forWhom.value} el ${day}${slot.time ? ` a las ${slot.time}` : ""}`,
            details: [forWhom, { label: "Fecha", value: `${day}${slot.time ? `, ${slot.time}` : ""}` }],
            warnings: [
              "Precio de esa fecha según el calendario de Viator: comprueba que quedan plazas",
              ...(leg.children ? ["Revisa la edad que cuenta como menor en esta actividad"] : []),
              ...(schedule.summary?.extraChargesSummary?.extraCharges ? ["Tiene cargos que se pagan en destino"] : []),
              ...(leg.accessible ? ["Confirma la accesibilidad con el organizador"] : []),
            ],
          };
        } catch (error) {
          console.error("[experiencias]", (error as Error).message);
          return null;
        }
      }),
    );
    const exact = read.filter((r): r is AutoItem => r !== null && r !== "full");
    // Si hay precios del día, los «desde» sobran. Las que no tienen plazas no se ofrecen
    if (exact.length) return exact;
    return top
      .filter((_, i) => read[i] !== "full")
      .map((p): AutoItem => {
        const each = p.pricing!.summary!.fromPrice!;
        const i = top.indexOf(p);
        return {
          ...base(p, i),
          total: round2(each * people),
          calculation: `desde ${formatMoney(each, currency)} × ${forWhom.value}`,
          details: [forWhom],
          warnings: ["Precio «desde»: confirma fecha, plazas y precio antes de enviarla"],
        };
      });

    function base(p: ViatorProduct, i: number) {
      return {
        id: `${leg.id}:actividad:${i}`,
        category: "activities" as const,
        legId: leg.id,
        title: p.title,
        currency,
        internal: {
          source: "Viator", image: p.images?.[0]?.variants?.find((v) => v.width >= 400)?.url, url: p.productUrl, otherPrices: [],
          rating: p.reviews?.combinedAverageRating, reviews: p.reviews?.totalReviews,
        },
      };
    }
  };
}
