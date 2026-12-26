// Actividades de Viator (acceso básico de afiliado, gratuito). Opcional: sin clave no se buscan.
import { formatMoney, round2 } from "./money";
import type { AutoItem, AutoLeg, FetchJson } from "./types";

interface ViatorProduct {
  title: string;
  productUrl?: string;
  pricing?: { summary?: { fromPrice?: number }; currency?: string };
  reviews?: { combinedAverageRating?: number; totalReviews?: number };
  images?: { variants?: { url: string; width: number }[] }[];
}

export function createViator(apiKey: string, fetchJson: FetchJson) {
  return async (leg: AutoLeg, currency: string): Promise<AutoItem[]> => {
    const data = (await fetchJson("https://api.viator.com/partner/search/freetext", {
      method: "POST",
      headers: {
        "exp-api-key": apiKey,
        Accept: "application/json;version=2.0",
        "Accept-Language": "es-ES",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        searchTerm: [leg.interests?.join(" "), leg.destination].filter(Boolean).join(" "),
        searchTypes: [{ searchType: "PRODUCTS", pagination: { start: 1, count: 8 } }],
        productFiltering: { dateRange: { from: leg.startDate, to: leg.endDate }, includeAutomaticTranslations: true },
        currency,
      }),
    })) as { products?: { results?: ViatorProduct[] } };
    const people = leg.adults + leg.children;
    return (data.products?.results ?? [])
      .filter((p) => (p.pricing?.summary?.fromPrice ?? 0) > 0)
      .slice(0, 8)
      .map((p, i): AutoItem => {
        const from = p.pricing!.summary!.fromPrice!;
        const paid = p.pricing!.currency ?? currency;
        return {
          id: `${leg.id}:actividad:${i}`,
          category: "activities",
          legId: leg.id,
          title: p.title,
          total: round2(from * people),
          currency: paid,
          calculation: `desde ${formatMoney(from, paid)} × ${people} ${people === 1 ? "persona" : "personas"}`,
          details: [{ label: "Para", value: `${people} ${people === 1 ? "persona" : "personas"}` }],
          // Es el precio más bajo por persona, no el de la fecha elegida
          warnings: ["Precio «desde»: confirma fecha, plazas y precio antes de enviarla"],
          internal: { source: "Viator", image: p.images?.[0]?.variants?.find((v) => v.width >= 400)?.url, url: p.productUrl, otherPrices: [], rating: p.reviews?.combinedAverageRating, reviews: p.reviews?.totalReviews },
        };
      });
  };
}
