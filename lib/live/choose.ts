// Elige económica, recomendada y superior con reglas fijas y explicables. Sin IA.
import type { AutoItem, OptionId } from "./types";

type Choice = Partial<Record<OptionId, AutoItem>>;
const byPrice = (a: AutoItem, b: AutoItem) => a.total - b.total;
const lowest = <T>(list: T[], score: (x: T) => number) => list.reduce((a, b) => (score(b) < score(a) ? b : a));

const AIRPORT_MINUTES = 120; // llegar antes, embarcar y salir del aeropuerto

export function chooseTransport(items: AutoItem[]): Choice {
  if (!items.length) return {};
  const cheapest = [...items].sort(byPrice)[0];
  // Al comparar avión con tren, el avión carga con el tiempo de aeropuerto
  const mixed = new Set(items.map((i) => i.category)).size > 1;
  const minutes = (i: AutoItem) => (i.internal.minutes ?? 9_999) + (mixed && i.category === "flights" ? AIRPORT_MINUTES : 0);
  const fastest = Math.min(...items.map(minutes));
  // Equilibrio: 60 % precio y 40 % duración, comparado con el mejor de cada uno
  const balance = (i: AutoItem) =>
    (i.internal.earlyReturn ? 0.5 : 0) + 0.6 * (i.total / cheapest.total) + 0.4 * (minutes(i) / fastest);
  // La superior es la más cómoda sin pasar del doble de la más barata; el triple en tren, donde las tarifas mínimas son muy bajas
  const comfortable = items.filter((i) => i.total <= cheapest.total * (i.category === "trains" ? 3 : 2));
  return {
    economica: cheapest,
    recomendada: lowest(items, balance),
    superior: lowest(comfortable, (i) => (i.internal.stops ?? 9) * 10_000 + minutes(i) + i.total / 1e6),
  };
}

export function chooseHotels(items: AutoItem[]): Choice {
  if (!items.length) return {};
  // Con opiniones suficientes y nota decente; si no queda ninguno, todos
  // Booking puntúa sobre 10 y Google sobre 5
  const rating = (i: AutoItem) => ((i.internal.rating ?? 0) / (i.internal.ratingMax ?? 5)) * 5;
  const trusted = items.filter((i) => rating(i) >= 3.5 && (i.internal.reviews ?? 0) >= 50);
  const pool = trusted.length ? trusted : items;
  const cheapest = [...pool].sort(byPrice)[0];
  const quality = (i: AutoItem) => rating(i) + (i.internal.stars ?? 0) * 0.3;
  // Si el siguiente cuesta mucho más, la recomendada es también la más barata
  const others = pool.filter((i) => i !== cheapest && i.total <= cheapest.total * 2);
  // Más calidad sin alejarse del precio de la económica
  const recommended = others.length ? lowest(others, (i) => 0.5 * (i.total / cheapest.total) - quality(i)) : cheapest;
  const better = pool.filter((i) => i !== cheapest && i !== recommended && i.total > recommended.total && i.total <= cheapest.total * 4);
  return {
    economica: cheapest,
    recomendada: recommended,
    superior: better.length ? lowest(better, (i) => -quality(i) + i.total / 1e6) : recommended,
  };
}

/** Traslado o coche: si el cliente lo pide, va en las tres opciones. */
export function chooseService(items: AutoItem[]): Choice {
  if (!items.length) return {};
  const cheapest = [...items].sort(byPrice)[0];
  const tagged = (tag: string, max: number) =>
    items.filter((i) => i.internal.tags?.includes(tag) && i.total <= cheapest.total * max).sort(byPrice)[0];
  // En coche: recomendado con cancelación y kilómetros libres; superior automático o todocamino
  const recommended = tagged("flexible", 1.5) ?? cheapest;
  return { economica: cheapest, recomendada: recommended, superior: tagged("superior", 3) ?? recommended };
}

/** Una experiencia en la recomendada, dos en la superior y ninguna en la económica. */
export function chooseActivities(items: AutoItem[]): Record<OptionId, AutoItem[]> {
  const best = [...items].sort((a, b) => value(b) - value(a));
  return { economica: [], recomendada: best.slice(0, 1), superior: best.slice(0, 2) };
}
const value = (i: AutoItem) => (i.internal.rating ?? 0) + Math.log10((i.internal.reviews ?? 0) + 1) * 0.3;
