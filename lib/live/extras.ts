import { applyItemMargin, type QuoteItem } from "@/lib/quotes/build-quote";
import { formatMoney, round2 } from "./money";
import type { LiveExtra } from "./trip";

export const EXTRA_NAMES: Record<LiveExtra["kind"], string> = { seguro: "Seguro de viaje", guia: "Guía", traslado: "Traslado", otro: "Otro" };
export const PER_NAMES: Record<LiveExtra["per"], string> = { total: "en total", persona: "por persona", persona_dia: "por persona y día" };

/** Un servicio con la tarifa de la agencia, calculado para los viajeros y los días de esta cotización. */
export function toExtraItem(extra: LiveExtra, index: number, people: number, days: number, currency = "EUR"): QuoteItem {
  const times = extra.per === "total" ? 1 : extra.per === "persona" ? people : people * days;
  const price = round2(extra.unit * times);
  const item: QuoteItem = {
    id: `transfer-extra-${extra.kind}-${index}`,
    type: "transfer",
    title: extra.title,
    provider: "Tarifa de la agencia",
    price,
    markup: 0,
    finalPrice: price,
    source: "inventory",
    currency,
    description: extra.per === "total" ? undefined : `Para ${people} ${people === 1 ? "persona" : "personas"}${extra.per === "persona_dia" ? ` y ${days} días` : ""}`,
    extra,
    agentInfo: {
      calculation: `${formatMoney(extra.unit, currency)} ${PER_NAMES[extra.per]}`,
      warnings: [],
      source: "Tu tarifa",
      otherPrices: [],
      searchedAt: new Date().toISOString(),
    },
  };
  applyItemMargin(item, extra.marginPercent);
  return item;
}
