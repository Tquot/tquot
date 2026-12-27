"use client";

import { useEffect, useState } from "react";
import type { LiveStatus } from "@/lib/live/status";

/** Franja que dice si TQuot va a cotizar con precios reales y, si no, qué falta. */
export function SourcesStatus() {
  const [status, setStatus] = useState<LiveStatus | "error" | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/live/status")
      .then((r) => (r.ok ? (r.json() as Promise<LiveStatus>) : Promise.reject(new Error(String(r.status)))))
      .then((s) => active && setStatus(s))
      .catch(() => active && setStatus("error"));
    return () => {
      active = false;
    };
  }, []);

  const strip = "border-b px-4 py-3 text-sm sm:px-6";
  if (!status) return <p role="status" className={`${strip} border-border-1 text-text-2`}>Comprobando las fuentes de precios…</p>;
  if (status === "error")
    return <p role="status" className={`${strip} border-amber-200 bg-amber-50 text-amber-900`}>No se ha podido comprobar si las fuentes de precios funcionan. Recarga la página.</p>;

  const failing = status.sources.filter((s) => s.state !== "ok");
  const searches = status.sources.find((s) => s.name === "SERPAPI_KEY" && s.state === "ok")?.detail;
  return (
    <div role="status" className={`${strip} ${status.live ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-900"}`}>
      <p className="font-semibold">
        {status.preview ? "Versión de prueba. " : ""}
        {status.live ? "Precios reales activados" : "Precios reales DESACTIVADOS: lo que cotices ahora puede llevar datos de ejemplo"}
        {status.live && searches ? `: ${searches}` : ""}
      </p>
      {failing.length ? (
        <ul className="mt-1 list-disc pl-5">
          {failing.map((s) => (
            <li key={s.name}>
              Sin {s.purpose}: {s.detail}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
