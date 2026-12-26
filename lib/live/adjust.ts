// Cambios del agente sobre una cotización ya buscada: no gastan búsquedas ni tokens.
import {
  applyItemMargin,
  getItemMarginPercent,
  itemsForPricing,
  syncQuotePricing,
  type Quote,
  type QuoteItem,
  type QuoteItemType,
} from "@/lib/quotes/build-quote";
import { toExtraItem } from "./extras";
import type { LiveExtra, LiveMargins, LivePreset } from "./trip";

export const PRESET_NAMES: Record<LivePreset, string> = {
  economica: "Económica",
  recomendada: "Recomendada",
  superior: "Superior",
};

/** Lo que TQuot ha buscado. Los servicios puestos a mano no dependen de la opción elegida. */
const items = (quote: Quote): QuoteItem[] => [
  ...quote.flights,
  ...quote.hotels,
  ...quote.experiences,
  ...quote.transfers.filter((t) => !t.extra),
];
const chosenExtras = (quote: Quote) => itemsForPricing(quote.transfers).filter((t) => t.extra);

export function applyPreset(quote: Quote, preset: LivePreset): void {
  const ids = new Set(quote.live?.presets[preset] ?? []);
  for (const item of items(quote)) item.alternative = !ids.has(item.id);
  syncQuotePricing(quote);
}

/** La opción que coincide con lo elegido, o null si el agente ha hecho su propia mezcla. */
export function matchingPreset(quote: Quote): LivePreset | null {
  const chosen = itemsForPricing(items(quote)).map((i) => i.id).sort().join();
  const found = Object.entries(quote.live?.presets ?? {}).find(([, ids]) => ids.length > 0 && [...ids].sort().join() === chosen);
  return (found?.[0] as LivePreset | undefined) ?? null;
}

export function presetTotal(quote: Quote, preset: LivePreset): number {
  const ids = new Set(quote.live?.presets[preset] ?? []);
  return [...items(quote).filter((i) => ids.has(i.id)), ...chosenExtras(quote)].reduce((sum, i) => sum + i.finalPrice, 0);
}

export function applyTypeMargin(quote: Quote, type: QuoteItemType, percent: number): void {
  for (const item of items(quote)) if (item.type === type) applyItemMargin(item, percent);
  syncQuotePricing(quote);
}

/** Margen que hay puesto en cada tipo, para no perderlo cuando un cambio vuelve a buscar. */
export function currentMargins(quote: Quote): LiveMargins {
  const of = (list: QuoteItem[]) => {
    const item = list.find((i) => !i.alternative) ?? list[0];
    return item && getItemMarginPercent(item);
  };
  return { vuelos: of(quote.flights), hoteles: of(quote.hotels), experiencias: of(quote.experiences), transfers: of(quote.transfers.filter((t) => !t.extra)) };
}

/** Añade un servicio con la tarifa de la agencia. */
export function addExtra(quote: Quote, extra: LiveExtra): void {
  const { passengers, durationDays } = quote.summary;
  const index = quote.transfers.filter((t) => t.extra).length;
  quote.transfers.push(toExtraItem(extra, index, passengers.total, durationDays, quote.pricing.currency));
  syncQuotePricing(quote);
}

/** Servicios puestos a mano y todavía incluidos, con el margen que tengan ahora. */
export function currentExtras(quote: Quote): LiveExtra[] {
  return chosenExtras(quote).map((t) => ({ ...t.extra!, marginPercent: getItemMarginPercent(t) }));
}
