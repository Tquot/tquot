import assert from "node:assert/strict";
import { test } from "vitest";
import { applyPreset, applyTypeMargin, currentMargins, matchingPreset, presetTotal } from "@/lib/live/adjust";
import { buildLiveQuote } from "@/lib/live/build";
import { joinRequest, parseLive } from "@/lib/live/parse";
import { createSerpApi } from "@/lib/live/serpapi";
import { createTrains } from "@/lib/live/trains";
import type { LiveTrip } from "@/lib/live/trip";
import { createViator } from "@/lib/live/viator";
import { mapSnapshotToPremiumQuote } from "@/lib/pdf/map-premium-quote";
import { selectPrimaryInGroup, syncQuotePricing } from "@/lib/quotes/build-quote";
import { createCars } from "@/lib/live/cars";
import { createFerries } from "@/lib/live/ferries";
import { createTransfers } from "@/lib/live/transfers";
import { createFakeGoogle, fakeConvert, fakeFerryhopper } from "./fake-sources";

type Leg = LiveTrip["legs"][number];
const leg = (changes: Partial<Leg> = {}): Leg => ({
  id: "l1", origin: "Madrid", originAirport: "MAD", destination: "Playa Blanca", destinationAirport: "ACE",
  startDate: "2027-05-10", endDate: "2027-05-17", adults: 2, children: 1, childrenAges: [6], rooms: 1, transport: "flight", ...changes,
});
const trip = (changes: Partial<LiveTrip> = {}): LiveTrip => ({
  label: "Familia Ejemplo", text: "petición", legs: [leg()], want: { hotels: true, activities: true, restaurants: true }, ...changes,
});
const deps = (failing?: "flights" | "hotels" | "booking") => {
  const { fetchJson } = createFakeGoogle(failing);
  return { serpapi: createSerpApi("S", fetchJson), trains: createTrains("T", fetchJson, fakeConvert), activities: createViator("V", fetchJson, fakeConvert),
    transfers: createTransfers("T", fetchJson, fakeConvert), cars: createCars("T", fetchJson, fakeConvert), ferries: createFerries(fakeFerryhopper, fakeConvert) };
};
const margins = { vuelos: 5, hoteles: 10, experiencias: 20 };

test("la cotización parte de la opción recomendada, con los márgenes de la agencia", async () => {
  const quote = await buildLiveQuote(trip(), { deps: deps(), margins });
  assert.equal(matchingPreset(quote), "recomendada");
  // Vuelo 142 € × 3, hotel 118 € × 7 noches, visita del día: 20 € × 2 y 10 € el menor
  assert.equal(quote.pricing.baseTotal, 426 + 826 + 50);
  assert.equal(quote.pricing.finalTotal, 426 + 21 + 826 + 83 + 50 + 10);
  assert.ok([...quote.flights, ...quote.hotels, ...quote.experiences].every((i) => i.source === "api"));
  assert.match(quote.hotels[0].title, /7 noches/);
});

test("cambiar de opción o de margen no vuelve a buscar", async () => {
  const quote = await buildLiveQuote(trip(), { deps: deps(), margins });
  applyPreset(quote, "economica");
  assert.equal(quote.pricing.baseTotal, 288 + 427);
  assert.equal(matchingPreset(quote), "economica");
  applyTypeMargin(quote, "hotel", 25);
  assert.equal(quote.pricing.margin, Math.round(288 * 0.05) + Math.round(427 * 0.25));
  assert.equal(presetTotal(quote, "economica"), quote.pricing.finalTotal);
});

test("el margen que pone el agente se conserva al pedir un cambio, y se respetan las estrellas", async () => {
  const before = await buildLiveQuote(trip(), { deps: deps(), margins });
  applyTypeMargin(before, "hotel", 25);
  const after = await buildLiveQuote(trip({ margins: currentMargins(before), legs: [leg({ minStars: 5 })] }), { deps: deps(), margins });
  assert.deepEqual(currentMargins(after), { vuelos: 5, hoteles: 25, experiencias: 20, transfers: undefined });
  assert.ok(after.hotels.length > 0 && after.hotels.every((h) => /5★/.test(h.title)));
});

test("Buenos Aires para 6 y Ushuaia para 3: dos destinos, sin mezclar elecciones", async () => {
  const quote = await buildLiveQuote(
    trip({
      want: { hotels: true, activities: false, restaurants: false },
      legs: [
        leg({ destination: "Buenos Aires", destinationAirport: "EZE", startDate: "2027-08-12", endDate: "2027-08-26", adults: 6, children: 0, childrenAges: [], rooms: 3 }),
        leg({ id: "l2", origin: "Buenos Aires", originAirport: "EZE", destination: "Ushuaia", destinationAirport: "USH", startDate: "2027-08-18", endDate: "2027-08-21", adults: 3, children: 0, childrenAges: [], rooms: 2 }),
      ],
    }),
    { deps: deps() },
  );
  assert.equal(new Set([...quote.flights, ...quote.hotels].map((i) => i.id)).size, quote.flights.length + quote.hotels.length);
  const other = quote.hotels.find((h) => h.legId === "l2" && h.alternative)!;
  selectPrimaryInGroup(quote, other.id);
  syncQuotePricing(quote);
  const chosen = quote.hotels.filter((h) => !h.alternative);
  assert.deepEqual(chosen.map((h) => h.legId).sort(), ["l1", "l2"]);
  assert.equal(quote.flights.find((f) => f.legId === "l2")!.flightDetails!.passengerCount, 3);
});

test("si falla una fuente avisa y no rellena con ejemplos", async () => {
  const quote = await buildLiveQuote(trip(), { deps: deps("flights") });
  assert.equal(quote.flights.length, 0);
  assert.equal(quote.live!.missing[0].category, "flights");
  assert.ok(quote.hotels.length > 0);
});

test("la vuelta va en la fecha de vuelta", async () => {
  const quote = await buildLiveQuote(trip(), { deps: deps() });
  assert.equal(quote.flights[0].flightDetails!.departureDate, "10/05/2027");
  assert.equal(quote.flights[0].flightDetails!.returnDetails!.departureDate, "17/05/2027");
});

test("el PDF del cliente lleva vuelta, experiencias y restaurantes, sin fuentes ni avisos", async () => {
  const quote = await buildLiveQuote(trip(), { deps: deps(), margins });
  const pdf = mapSnapshotToPremiumQuote(quote, { departure_date: "2027-05-10", return_date: "2027-05-17", destination: "Playa Blanca", origin: "Madrid" });
  assert.equal(pdf.hotels[0].checkOut, "2027-05-17");
  assert.equal(pdf.hotels[0].boardCode, undefined);
  assert.equal(pdf.flights[0].returnLeg!.departureDate, "17/05/2027");
  assert.equal(pdf.flights[0].price, 426);
  assert.equal(pdf.flights[0].destination, "Playa Blanca");
  assert.equal(pdf.hotels[0].destination, "Playa Blanca");
  assert.equal(pdf.experiences.length, 1);
  assert.equal(pdf.places![0].title, "Dónde comer");
  const json = JSON.stringify(pdf);
  for (const secret of ["Google", "Viator", "Web Uno", "confirma", "+34", "https://hotel.example"]) assert.ok(!json.includes(secret), secret);
});

test("al pedir un cambio se relee la petición con el cambio al final", async () => {
  assert.equal(joinRequest({ text: " a Roma " }), "a Roma");
  let read = "";
  const result = await parseLive({ text: "mejor 5 estrellas", previousText: "a Roma" }, async (text) => {
    read = text;
    return { label: "x", legs: [], want: trip().want, questions: ["¿Qué días?"], assumptions: [] };
  });
  assert.match(read, /^a Roma[\s\S]*sustituye[\s\S]*5 estrellas$/);
  assert.equal(result.status, "needs_input");
});
