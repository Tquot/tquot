import type { FetchJson } from "./types";

/** Llamada real, con tiempo límite. Los errores nunca llevan la dirección, porque incluye la clave. */
export const fetchJson: FetchJson = async (url, init) => {
  const host = new URL(url).host;
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(40_000) });
  } catch {
    throw new Error(`${host} no ha respondido`);
  }
  const data = await response.json().catch(() => null);
  if (!data || (!response.ok && !data.error)) throw new Error(`${host} ha respondido con el error ${response.status}`);
  return data;
};
