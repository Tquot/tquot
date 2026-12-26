import assert from "node:assert/strict";
import { test } from "vitest";
import { checkRequest, createReader, REQUEST_SCHEMA, type RawRequest } from "@/lib/live/read-request";

const TEXT = "Hola, somos 2 adultos y queremos ir en tren de Madrid a Córdoba del 15 al 17 de enero, con hotel, alguna visita y sitios para comer. Mi madre va en silla de ruedas. Gracias, Ana";
const read = (changes: object = {}, top: object = {}): RawRequest => ({
  clientName: "Ana", hotels: true, activities: true, restaurants: true, otherServices: [],
  legs: [{
    origin: "Madrid", originAirport: "MAD", destination: "Córdoba", destinationCity: null, destinationAirport: null,
    startDate: "2027-01-15", endDate: "2027-01-17", datesEvidence: "del 15 al 17 de enero", adults: 2, children: 0, childrenAges: [],
    travelersEvidence: "somos 2 adultos", rooms: null, transport: "train", directOnly: false, minStars: null, accessible: true, interests: [], food: null, ...changes,
  }],
  ...top,
});
const today = new Date("2026-12-26T10:00:00Z");

test("una petición completa se puede cotizar sin preguntar", () => {
  const result = checkRequest(read(), TEXT, today);
  assert.deepEqual(result.questions, []);
  assert.equal(result.legs[0].rooms, 1);
  assert.equal(result.legs[0].accessible, true);
  assert.match(result.assumptions[0], /1 habitación/);
});

test("lo que falta o no está escrito se pregunta, no se supone", () => {
  assert.match(checkRequest(read({ startDate: null }), TEXT, today).questions[0], /días/);
  // El modelo dice una frase que la petición no contiene
  assert.match(checkRequest(read({ adults: 4, travelersEvidence: "somos 4 adultos" }), TEXT, today).questions[0], /personas/);
  assert.match(checkRequest(read({ startDate: "2026-01-15", endDate: "2026-01-17" }), TEXT, today).questions[0], /días/);
  assert.match(checkRequest(read({ children: 2 }), TEXT, today).questions[0], /edades/);
  assert.match(checkRequest(read({ transport: "flight" }), TEXT, today).questions[0], /aeropuertos/);
  assert.match(checkRequest(read({ origin: null }), TEXT, today).questions[0], /dónde salen/);
});

test("lo que TQuot no busca se avisa al agente", () => {
  const result = checkRequest(read({}, { otherServices: ["traslados", "seguro"] }), TEXT, today);
  assert.match(result.assumptions.at(-1)!, /traslados, seguro/);
});

test("la lectura hace una sola llamada, con la fecha de hoy y un esquema cerrado", async () => {
  const sent: { messages: { content: string }[] }[] = [];
  const reader = createReader({ messages: { create: async (p) => (sent.push(p as (typeof sent)[number]), { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(read()) }] }) } }, () => today);
  assert.equal((await reader(TEXT)).label, "Ana");
  assert.equal(sent.length, 1);
  assert.match(sent[0].messages[0].content, /Hoy es 2026-12-26/);
  assert.equal(REQUEST_SCHEMA.additionalProperties, false);
  await assert.rejects(reader("  "), /Pega la petición/);
});

test("traslados, coche, régimen, seguro y país llegan a la búsqueda", () => {
  const result = checkRequest(read({ transfers: true, car: true, board: "half", originCountry: "ES", destinationCountry: "es" }, { insurance: true }), TEXT, today);
  const [leg] = result.legs;
  assert.deepEqual([leg.transfers, leg.car, leg.board, leg.originCountry, leg.destinationCountry], [true, true, "half", "ES", undefined]);
  assert.equal(result.want.insurance, true);
  assert.equal(checkRequest(read({ board: "not_said" }), TEXT, today).legs[0].board, undefined);
});
