"use client";

import { useEffect, useState } from "react";
import type { LiveExtra } from "@/lib/live/trip";
import { EXTRA_NAMES, PER_NAMES } from "@/lib/live/extras";
import { formatMoney } from "@/lib/live/money";

const STORAGE_KEY = "tquot.tarifas-propias";
type Saved = Partial<Record<LiveExtra["kind"], LiveExtra>>;

// El navegador puede tener el almacenamiento bloqueado: sin él, solo no se recuerdan las tarifas
function loadSaved(): Saved {
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as Saved;
  } catch {
    return {};
  }
}

interface Props {
  onAdd: (extra: LiveExtra) => void;
  /** Tipo de servicio que pide el cliente y falta por añadir. */
  startWith?: LiveExtra["kind"];
  currency: string;
}

const field = "mt-1 block rounded-md border border-border-2 bg-paper px-3 py-2 text-ink";

/** Seguro, guía o cualquier servicio con la tarifa de la agencia. Recuerda la última de cada tipo. */
export function AddServiceForm({ onAdd, startWith, currency }: Props) {
  const [saved, setSaved] = useState<Saved>({});
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<LiveExtra["kind"]>("seguro");
  const [title, setTitle] = useState(EXTRA_NAMES.seguro);
  const [unit, setUnit] = useState("");
  const [per, setPer] = useState<LiveExtra["per"]>("persona_dia");

  useEffect(() => setSaved(loadSaved()), []);

  const fill = (next: LiveExtra["kind"]) => {
    const last = saved[next];
    setKind(next);
    setTitle(last?.title ?? (next === "otro" ? "" : EXTRA_NAMES[next]));
    setUnit(last ? String(last.unit) : "");
    setPer(last?.per ?? (next === "seguro" ? "persona_dia" : "total"));
  };

  const add = (extra: LiveExtra) => {
    const next = { ...saved, [extra.kind]: extra };
    setSaved(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Sin almacenamiento, el servicio se añade igual
    }
    onAdd(extra);
    setOpen(false);
  };

  const amount = Number(unit.replace(",", "."));
  const valid = title.trim() !== "" && unit.trim() !== "" && amount >= 0;
  const quick = startWith ? saved[startWith] : undefined;

  if (!open) {
    return (
      <div className="flex flex-wrap gap-3">
        {quick ? (
          <button type="button" onClick={() => add(quick)} className="rounded-md bg-tquot-teal px-4 py-2 text-sm font-semibold text-white">
            Añadir {quick.title}: {formatMoney(quick.unit, currency)} {PER_NAMES[quick.per]}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => {
            fill(startWith ?? kind);
            setOpen(true);
          }}
          className="rounded-md border border-border-2 px-4 py-2 text-sm font-semibold text-ink hover:border-tquot-teal"
        >
          Añadir servicio
        </button>
      </div>
    );
  }

  return (
    <form
      className="space-y-3 rounded-md border border-border-2 p-4 text-sm text-text-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) add({ kind, title: title.trim(), unit: amount, per, marginPercent: saved[kind]?.marginPercent ?? 0 });
      }}
    >
      <div className="flex flex-wrap gap-3">
        <label>
          Tipo
          <select value={kind} onChange={(event) => fill(event.target.value as LiveExtra["kind"])} className={field}>
            {Object.entries(EXTRA_NAMES).map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </label>
        <label className="min-w-48 flex-1">
          Nombre que ve el cliente
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} className={`${field} w-full`} />
        </label>
        <label>
          Tu coste ({currency === "EUR" ? "€" : currency})
          <input value={unit} onChange={(event) => setUnit(event.target.value)} inputMode="decimal" className={`${field} w-28 font-mono`} />
        </label>
        <label>
          Se cobra
          <select value={per} onChange={(event) => setPer(event.target.value as LiveExtra["per"])} className={field}>
            {Object.entries(PER_NAMES).map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      <p>Se añade sin margen. Puedes ponérselo después en su tarjeta.</p>
      <div className="flex gap-3">
        <button type="submit" disabled={!valid} className="rounded-md bg-tquot-teal px-4 py-2 font-semibold text-white disabled:opacity-50">
          Añadir
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-border-2 px-4 py-2 font-semibold text-ink">
          Cancelar
        </button>
      </div>
    </form>
  );
}
