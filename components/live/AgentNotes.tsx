"use client";

import type { QuoteItem } from "@/lib/quotes/build-quote";
import { formatMoney } from "@/lib/live/money";

/** De dónde sale el precio y qué hay que confirmar. Solo lo ve el agente. */
export function AgentNotes({ item }: { item: QuoteItem }) {
  const info = item.agentInfo;
  if (!info) return null;
  const currency = item.currency ?? "EUR";

  return (
    <div className="mt-3 space-y-2 text-sm" onClick={(event) => event.stopPropagation()}>
      <p className="text-tquot-muted">
        {info.source}: {info.calculation}
        {info.rating ? `. Nota ${String(info.rating).replace(".", ",")} sobre ${info.ratingMax ?? 5} con ${info.reviews ?? 0} opiniones` : ""}
      </p>
      {info.otherPrices.length > 1 ? (
        <p className="text-tquot-muted">
          Por noche: {info.otherPrices.map((p) => `${p.source} ${formatMoney(p.perNight, currency)}`).join(", ")}
        </p>
      ) : null}
      {info.warnings.length > 0 ? (
        <ul className="space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
          {info.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
      {info.url?.startsWith("https://") || info.url?.startsWith("http://") ? (
        <a href={info.url} target="_blank" rel="noopener noreferrer" className="inline-block font-semibold text-tquot-teal underline">
          Ver en la web
        </a>
      ) : null}
    </div>
  );
}
