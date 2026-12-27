import "server-only";

export type KeyName = "ANTHROPIC_API_KEY" | "SERPAPI_KEY" | "APIFY_TOKEN" | "VIATOR_KEY";

/** Clave de una fuente, sin los espacios, saltos o comillas que se cuelan al pegarla. */
export function key(name: KeyName): string | undefined {
  return process.env[name]?.trim().replace(/^["']|["']$/g, "") || undefined;
}
