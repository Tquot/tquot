export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatMoney(n: number, currency: string): string {
  const s = new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
    useGrouping: "always" as unknown as boolean,
  }).format(n);
  return `${s} ${currency === "EUR" ? "€" : currency}`;
}

export function nightsBetween(start: string, end: string): number {
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  return Math.max(1, Math.round(ms / 86_400_000));
}

/** Minúsculas y un solo espacio, para comparar frases copiadas de la petición. */
export function normalizeText(s: string): string {
  return s.replace(/[\u00a0\u202f\s]+/g, " ").trim().toLowerCase();
}
