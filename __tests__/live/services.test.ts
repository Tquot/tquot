import assert from "node:assert/strict";
import { test } from "vitest";
import { addExtra, applyPreset, currentExtras, matchingPreset, presetTotal } from "@/lib/live/adjust";
import { readBoard } from "@/lib/live/booking";
import { buildLiveQuote } from "@/lib/live/build";
import { createCars } from "@/lib/live/cars";
import { createFerries, createFerryhopper } from "@/lib/live/ferries";
import { createSerpApi } from "@/lib/live/serpapi";
import { createTrains } from "@/lib/live/trains";
import { createTransfers } from "@/lib/live/transfers";
import type { LiveTrip } from "@/lib/live/trip";
import type { AutoLeg } from "@/lib/live/types";
import { createViator, findSlot, groupPrice } from "@/lib/live/viator";
import { mapSnapshotToPremiumQuote } from "@/lib/pdf/map-premium-quote";
import { toggleTransferInQuote } from "@/lib/quotes/build-quote";
import { createFakeGoogle, fakeConvert, fakeFerryhopper } from "./fake-sources";

type Leg = LiveTrip["legs"][number];
const leg = (changes: Partial<Leg> = {}): Leg => ({
  id: "l1", origin: "Madrid", originAirport: "MAD", destination: "Playa Blanca", destinationAirport: "ACE", destinationCity: "Lanzarote",
  startDate: "2027-05-10", endDate: "2027-05-17", adults: 4, children: 0, childrenAges: [], rooms: 2, transport: "flight", ...changes,
});
const trip = (legs: Leg[], changes: Partial<LiveTrip> = {}): LiveTrip => ({
  label: "Ejemplo", text: "petición", legs, want: { hotels: true, activities: false, restaurants: false }, ...changes,
});
const setup = (failing?: "booking") => {
  const { fetchJson, calls } = createFakeGoogle(failing);
  const deps = {
    serpapi: createSerpApi("S", fetchJson), trains: createTrains("T", fetchJson, fakeConvert), activities: createViator("V", fetchJson, fakeConvert),
    transfers: createTransfers("T", fetchJson, fakeConvert), cars: createCars("T", fetchJson, fakeConvert), ferries: createFerries(fakeFerryhopper, fakeConvert),
  };
  return { deps, calls, fetchJson };
};

test("traslados: vehículos suficientes para el grupo, ida y vuelta, en euros y con la hora del vuelo", async () => {
  const quote = await buildLiveQuote(trip([leg({ transfers: true })]), { deps: setup().deps, margins: { transfers: 10 } });
  // 4 personas. Monovolumen: 60 $ × 0,9 × 2 trayectos. Turismo de 3 plazas: hacen falta 2 coches
  const [van, sedan] = quote.transfers;
  assert.equal(van.price, 108);
  assert.equal(sedan.price, 144);
  assert.equal(van.alternative, false);
  assert.equal(van.marginPercent, 10);
  assert.match(van.title, /monovolumen/);
  // Aterriza a las 9:05 y se recoge media hora después; vuela a las 18:10 y sale tres horas antes
  assert.match(van.description!, /10\/05\/2027 09:35/);
  assert.match(van.description!, /17\/05\/2027 15:10/);
  assert.match(van.description!, /Hotel Ejemplo Mar/);
});

test("coche: plazas para todos, si una web de Kayak falla prueba la otra y ajusta la recogida al vuelo", async () => {
  const quote = await buildLiveQuote(trip([leg({ car: true, adults: 5, rooms: 3 })]), { deps: setup().deps });
  assert.ok(quote.transfers.every((c) => !/Mini Muestra|Compacto Caro/.test(c.title)));
  const chosen = quote.transfers.find((c) => !c.alternative)!;
  assert.equal(chosen.price, 149);
  assert.match(chosen.description!, /Recogida: 10\/05\/2027 10:00/);
  assert.match(chosen.description!, /Devolución: 17\/05\/2027 15:30/);
});

test("al elegir otro coche se quita el anterior, y el traslado no se toca", async () => {
  const quote = await buildLiveQuote(trip([leg({ car: true, transfers: true })]), { deps: setup().deps });
  const suv = quote.transfers.find((c) => /Todocamino/.test(c.title))!;
  toggleTransferInQuote(quote, suv.id);
  const on = quote.transfers.filter((t) => !t.alternative);
  assert.equal(on.length, 2);
  assert.ok(on.includes(suv) && on.some((t) => /Traslado/.test(t.title)));
});

test("ferri: asiento más barato por persona, para todos y con aviso de que es orientativo", async () => {
  const quote = await buildLiveQuote(
    trip([leg({ origin: "Barcelona", destination: "Palma", destinationCity: undefined, transport: "ferry" })]),
    { deps: setup().deps },
  );
  assert.equal(quote.flights[0].price, 4 * 90);
  assert.equal(quote.flights[0].flightDetails!.mode, "ferry");
  assert.match(quote.flights[0].agentInfo!.warnings[0], /orientativo/);
});

test("el cliente de Ferryhopper abre sesión, entiende respuestas en flujo y no oculta los errores", async () => {
  const seen: { method: string; session: string | null }[] = [];
  const reply = (result: object) => async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init!.body));
    seen.push({ method: body.method, session: new Headers(init!.headers).get("mcp-session-id") });
    if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
    const data = JSON.stringify({ jsonrpc: "2.0", id: body.id, result: body.method === "initialize" ? {} : result });
    return new Response(`event: message\ndata: ${data}\n\n`, { headers: { "mcp-session-id": "abc", "content-type": "text/event-stream" } });
  };
  const good = createFerryhopper(reply({ content: [{ type: "text", text: '{"legs":[]}' }] }) as typeof fetch);
  assert.deepEqual(await good("search_ferry_trips", {}), { legs: [] });
  assert.deepEqual(seen.map((s) => s.session), [null, "abc", "abc"]);
  const bad = createFerryhopper(reply({ isError: true, content: [{ type: "text", text: "puerto desconocido" }] }) as typeof fetch);
  await assert.rejects(bad("search_ferry_trips", {}), /puerto desconocido/);
});

test("trenes: suma Iryo, no repite el mismo tren y descarta autobuses y trenes sin precio", async () => {
  const { deps } = setup();
  const base: AutoLeg = { ...leg(), destination: "Córdoba", destinationCity: undefined, startDate: "2027-01-15", endDate: "2027-01-17", adults: 1, transport: "train" };
  const spain = await deps.trains(base, "EUR");
  assert.ok(spain.some((t) => /iryo/i.test(t.title)));
  assert.ok(spain.every((t) => !/Autobuses/.test(t.title)));
  // La salida de las 13:20 llega por las dos vías: vale el precio de Renfe (31), no el de Trainline (35)
  assert.ok(spain.every((t) => !/35 €/.test(t.calculation)));
});

test("fuera de España solo se consulta Trainline", async () => {
  const { deps, calls } = setup();
  await deps.trains({ ...leg(), origin: "París", originCountry: "FR", destination: "Lyon", destinationCountry: "FR", transport: "train" }, "EUR");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((u) => u.pathname.includes("trainline")));
});

test("régimen: se lee, se cumple el que pide el cliente y se avisa si no lo hay", async () => {
  assert.equal(readBoard("Desayuno y cena incluidos"), "half");
  assert.equal(readBoard("All-inclusive"), "all");
  assert.equal(readBoard(undefined), null);
  const half = await buildLiveQuote(trip([leg({ board: "half" })]), { deps: setup().deps });
  assert.deepEqual(half.hotels.map((h) => h.board), ["Media pensión"]);
  // 214 € × 7 noches × 2 habitaciones, más 14 € de tasas
  assert.equal(half.hotels[0].price, 214 * 7 * 2 + 14);
  const all = await buildLiveQuote(trip([leg({ board: "all" })]), { deps: setup().deps });
  assert.match(all.hotels[0].agentInfo!.warnings[0], /todo incluido/);
});

test("si Booking falla se usa Google y se avisa de que falta el régimen", async () => {
  const quote = await buildLiveQuote(trip([leg()]), { deps: setup("booking").deps });
  assert.ok(quote.hotels.length > 0);
  assert.equal(quote.hotels[0].board, undefined);
  assert.match(quote.hotels[0].agentInfo!.warnings.join(), /régimen/);
});

test("experiencias: precio del día, evitando los días sin plazas, con tarifa de menor y cambio de moneda", async () => {
  const items = await setup().deps.activities({ ...leg(), adults: 2, children: 1, childrenAges: [6] }, "EUR");
  const tour = items.find((i) => /Visita/.test(i.title))!;
  assert.equal(tour.total, 50);
  assert.match(tour.details[1].value, /^12\/05\/2027, 10:00/); // el 11 no hay plazas
  assert.equal(items.find((i) => /Cata/.test(i.title))!.total, 90); // (40 × 2 + 20) $ × 0,9
});

test("precio de grupo: por unidad, por tamaño y con ofertas solo si están vigentes", () => {
  const one = (extra: object, amount = 100) => ({ price: { original: { recommendedRetailPrice: amount } }, ...extra });
  assert.equal(groupPrice([one({ pricingPackageType: "UNIT", maxTravelers: 6 }, 300)], 4, 1, "2027-05-11", "2026-12-26"), 300);
  assert.equal(groupPrice([one({ pricingPackageType: "UNIT", maxTravelers: 3 }, 300)], 4, 1, "2027-05-11", "2026-12-26"), null);
  const offer = (offerEndDate: string) => ({ pricingPackageType: "PER_PERSON", ageBand: "ADULT", price: { original: { recommendedRetailPrice: 100 }, special: { recommendedRetailPrice: 80, offerEndDate } } });
  assert.equal(groupPrice([offer("2026-12-31")], 2, 0, "2027-05-11", "2026-12-26"), 160);
  assert.equal(groupPrice([offer("2026-12-01")], 2, 0, "2027-05-11", "2026-12-26"), 200);
  assert.equal(findSlot({ bookableItems: [] }, leg(), "2026-12-26"), null);
});

test("seguro con tarifa propia: se calcula, sobrevive a los cambios y se adapta a los viajeros", async () => {
  const { deps } = setup();
  const quote = await buildLiveQuote(trip([leg()], { want: { hotels: true, activities: false, restaurants: false, insurance: true } }), { deps });
  assert.ok(quote.live!.missing.some((m) => m.category === "insurance"));
  const before = quote.pricing.finalTotal;
  addExtra(quote, { kind: "seguro", title: "Seguro de viaje", unit: 1.9, per: "persona_dia", marginPercent: 0 });
  assert.equal(quote.transfers[0].price, 60.8); // 1,90 € × 4 personas × 8 días
  assert.ok(quote.pricing.finalTotal > before);
  applyPreset(quote, "economica");
  assert.equal(quote.transfers[0].alternative ?? false, false);
  assert.equal(matchingPreset(quote), "economica");
  assert.equal(presetTotal(quote, "economica"), quote.pricing.finalTotal);

  const again = await buildLiveQuote(trip([leg({ adults: 2, rooms: 1 })], { extras: currentExtras(quote) }), { deps });
  assert.equal(again.transfers[0].price, 30.4);
});

test("el PDF del cliente lleva los servicios y ni fuentes ni avisos internos", async () => {
  const quote = await buildLiveQuote(trip([leg({ car: true, transfers: true })]), { deps: setup().deps });
  const pdf = mapSnapshotToPremiumQuote(quote, { departure_date: "2027-05-10", return_date: "2027-05-17", destination: "Playa Blanca", origin: "Madrid" });
  assert.equal(pdf.transfers.length, 2);
  const json = JSON.stringify(pdf);
  for (const secret of ["Kayak", "Booking", "Taxis Ejemplo", "fianza", "booking.example", "coches.example"]) assert.ok(!json.includes(secret), secret);
});
