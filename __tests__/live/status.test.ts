import assert from "node:assert/strict";
import { test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { checkSource, SOURCES } = await import("@/lib/live/status");
const source = (name: string) => SOURCES.find((s) => s.name === name)!;
const answers = (status: number, body: object) => (async () => Response.json(body, { status })) as unknown as typeof fetch;

test("si la variable tiene una errata en el nombre, dice cuál es", async () => {
  const s = await checkSource(source("SERPAPI_KEY"), undefined, fetch, ["PATH", "SERAPI_KEY"]);
  assert.equal(s.state, "missing");
  assert.match(s.detail, /SERAPI_KEY y debe llamarse SERPAPI_KEY/);
  assert.match((await checkSource(source("APIFY_TOKEN"), undefined, fetch, ["RAPIDAPI_KEY"])).detail, /falta APIFY_TOKEN/);
});

test("distingue clave buena, clave mala, cuenta sin saldo y caída, sin enseñar la clave", async () => {
  const ok = await checkSource(source("SERPAPI_KEY"), "secreta", answers(200, { total_searches_left: 240 }));
  assert.deepEqual([ok.state, ok.detail], ["ok", "quedan 240 búsquedas este mes"]);
  const bad = await checkSource(source("APIFY_TOKEN"), "secreta", answers(401, { error: { type: "user-or-token-not-found" } }));
  assert.equal(bad.state, "rejected");
  const broke = await checkSource(source("ANTHROPIC_API_KEY"), "secreta", answers(400, { error: { message: "Your credit balance is too low" } }));
  assert.match(broke.detail, /saldo/);
  const down = await checkSource(source("SERPAPI_KEY"), "secreta", (async () => { throw new Error("secreta"); }) as unknown as typeof fetch);
  assert.equal(down.state, "unreachable");
  assert.ok(!JSON.stringify([ok, bad, broke, down]).includes("secreta"));
});
