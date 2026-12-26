"use client";

import type { Quote, QuoteItemType } from "@/lib/quotes/build-quote";
import { getItemMarginPercent } from "@/lib/quotes/build-quote";
import { matchingPreset, PRESET_NAMES, presetTotal } from "@/lib/live/adjust";
import type { LivePreset } from "@/lib/live/trip";
import { formatMoney } from "@/lib/live/money";

const PRESETS: LivePreset[] = ["economica", "recomendada", "superior"];
const HOURS_24 = 24 * 60 * 60 * 1000;

interface Props {
  quote: Quote;
  onPreset: (preset: LivePreset) => void;
  onTypeMargin: (type: QuoteItemType, percent: number) => void;
}

/** Las tres opciones, los márgenes de toda la cotización y lo que falta por resolver. */
export function LiveQuoteBar({ quote, onPreset, onTypeMargin }: Props) {
  const live = quote.live;
  if (!live) return null;
  const active = matchingPreset(quote);
  const old = Date.now() - Date.parse(live.searchedAt) > HOURS_24;
  const groups = [
    { type: "flight" as const, label: quote.flights.some((f) => f.flightDetails?.mode === "train") ? "Transporte" : "Vuelos", items: quote.flights },
    { type: "hotel" as const, label: "Hoteles", items: quote.hotels },
    { type: "experience" as const, label: "Experiencias", items: quote.experiences },
  ].filter((g) => g.items.length > 0);

  return (
    <section className="space-y-5 rounded-lg border border-border-1 bg-paper p-5">
      {old ? (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Estos precios tienen más de 24 horas. Escribe «actualiza los precios» en el chat antes de enviarla.
        </p>
      ) : null}

      <div>
        <h3 className="mb-3 text-sm font-semibold text-ink">Elige un punto de partida y cambia lo que quieras</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          {PRESETS.filter((id) => live.presets[id]?.length).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={active === id}
              onClick={() => onPreset(id)}
              className={`rounded-lg border p-3 text-left transition-colors ${
                active === id ? "border-tquot-teal bg-tquot-teal/10" : "border-border-2 hover:border-tquot-teal"
              }`}
            >
              <span className="block text-sm text-text-2">{PRESET_NAMES[id]}</span>
              <span className="block font-mono text-lg font-semibold tabular-nums text-ink">
                {formatMoney(presetTotal(quote, id), quote.pricing.currency)}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="mb-3 text-sm font-semibold text-ink">Tu margen</h3>
        <div className="flex flex-wrap gap-4">
          {groups.map(({ type, label, items }) => {
            const margins = new Set(items.map((i) => getItemMarginPercent(i)));
            const single = margins.size === 1 ? [...margins][0] : null;
            return (
              <label key={type} className="text-sm text-text-2">
                {label}
                <span className="mt-1 flex items-center gap-1">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    value={single ?? ""}
                    placeholder="Varios"
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      if (event.target.value !== "" && next >= 0 && next <= 100) onTypeMargin(type, next);
                    }}
                    className="w-24 rounded-md border border-border-2 bg-paper px-3 py-2 font-mono text-ink"
                  />
                  %
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {live.missing.length > 0 ? (
        <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p className="font-semibold">Revisa esto antes de enviarla</p>
          <ul className="mt-1 space-y-1">
            {live.missing.map((m) => (
              <li key={`${m.legId}${m.category}`}>
                {m.destination}: {m.reason}.
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
