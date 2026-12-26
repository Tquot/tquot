// Respuestas FICTICIAS con la forma que documentan SerpApi, Apify, Viator y Ferryhopper. No son precios reales.
import type { CallTool } from "@/lib/live/ferries";
import type { Convert, FetchJson } from "@/lib/live/types";

/** Cambio inventado: 1 USD = 0,9 €. */
export const fakeConvert: Convert = async (amount, from, to) => (from === to ? amount : amount * 0.9);

const segment = (airline: string, number: string, from: string, to: string, dep: string, arr: string, duration: number) => ({
  departure_airport: { name: from, id: from, time: dep },
  arrival_airport: { name: to, id: to, time: arr },
  duration, airline, airline_logo: "", travel_class: "Economy", flight_number: number,
});

export function createFakeGoogle(failing: "none" | "flights" | "hotels" | "booking" = "none") {
  const calls: URL[] = [];
  const fetchJson: FetchJson = async (raw, init) => {
    const url = new URL(raw);
    const q = url.searchParams;
    calls.push(url);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (url.host === "api.apify.com" && url.pathname.includes("kayak")) {
      if (body.kayakSite === "kayak.es") throw new Error("web no admitida");
      const car = (carName: string, carClass: string, totalPrice: number, seats: number, transmission: string, more: object = {}) => ({
        carName, carClass, totalPrice, seats, transmission, currency: "EUR", rentalCompany: "Coches Ejemplo", bookingSite: "Web Ficticia",
        freeCancellation: true, mileagePolicy: "unlimited", bookingUrl: "https://coches.example/", carTypeGroups: [], ...more,
      });
      return [
        car("Mini Muestra", "Mini", 118, 4, "manual", { freeCancellation: false }), car("Compacto Muestra", "Compacto", 149, 5, "manual"),
        car("Compacto Caro", "Compacto", 190, 5, "manual"), car("Todocamino Ficticio", "SUV", 263, 5, "automatic", { carTypeGroups: ["suv"] }),
      ];
    }
    if (url.host === "api.apify.com" && url.pathname.includes("taxi")) {
      const taxi = (type: string, maxPassengers: number, price: number) => ({ direction: "outbound", supplier: { name: "Taxis Ejemplo" }, vehicle: { type, maxPassengers }, price, currency: "USD" });
      return [taxi("Standard", 3, 40), taxi("Standard", 3, 50), taxi("People carrier", 6, 60)];
    }
    if (url.host === "api.apify.com" && url.pathname.includes("trainline")) {
      const at = (time: string) => `${body.departureDate}T${time}:00+01:00`;
      const trip = (carrier: string, dep: string, arr: string, durationMinutes: number, standardPrice: number | null, changes = 0, transportMode = "train") => ({
        recordType: "journey", departAt: at(dep), arriveAt: at(arr), durationMinutes, changes, carriers: [carrier], standardPrice, currency: "EUR", legs: [{ transportMode }],
      });
      return [
        trip("iryo", "11:15", "13:47", 152, 29), trip("Renfe", "13:20", "15:58", 158, 35), trip("Autobuses Muestra", "09:00", "13:00", 240, 9, 0, "coach"),
        trip("iryo", "18:00", "20:30", 150, null),
      ];
    }
    if (url.host === "api.apify.com") {
      const [from, to] = body.routes[0].split(" -> ");
      const train = (operator: string, product: string, trainNumber: string, departureTime: string, arrivalTime: string, durationMinutes: number, price: number | null, soldOut = false) => ({
        recordType: "train", date: body.startDate, operator, product, trainNumber, departureTime, arrivalTime, durationMinutes, price, soldOut,
        departureStation: from, arrivalStation: to, direct: true, currency: "EUR",
      });
      return [
        train("ouigo", "OUIGO", "6010", "06:40", "09:30", 170, 24),
        train("renfe", "AVLO", "2060", "13:20", "15:58", 158, 31),
        train("renfe", "AVE", "2100", "10:00", "12:30", 150, 68),
        train("renfe", "AVE", "2010", "08:00", "10:30", 150, null, true),
      ];
    }
    if (url.host === "api.viator.com" && url.pathname.includes("schedules")) {
      const code = url.pathname.split("/").at(-1)!;
      // Tarifas distintas para una persona y para dos o más, y un día sin plazas
      const price = { V1: 20, V2: 40, V3: 60 }[code] ?? 0;
      const adult = (each: number, minTravelers: number, maxTravelers: number) => ({ pricingPackageType: "PER_PERSON", ageBand: "ADULT", minTravelers, maxTravelers, price: { original: { recommendedRetailPrice: each } } });
      const child = { pricingPackageType: "PER_PERSON", ageBand: "CHILD", minTravelers: 1, maxTravelers: 15, price: { original: { recommendedRetailPrice: price / 2 } } };
      return {
        productCode: code, currency: code === "V2" ? "USD" : "EUR",
        bookableItems: [{ seasons: [{ startDate: "2026-01-01", pricingRecords: [{ daysOfWeek: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"], timedEntries: [
          { startTime: "10:00", unavailableDates: [{ date: "2027-05-11" }], pricingDetails: [adult(price * 1.5, 1, 1), adult(price, 2, 15), child] },
        ] }] }] }],
      };
    }
    if (url.host === "api.viator.com") {
      const codes: Record<string, string> = { Visita: "V1", Cata: "V2", Taller: "V3" };
      const tour = (title: string, fromPrice: number, rating: number, reviews: number) => ({
        title, productCode: codes[title.split(" ")[0]], productUrl: "https://viator.example/", pricing: { summary: { fromPrice }, currency: "EUR" }, reviews: { combinedAverageRating: rating, totalReviews: reviews },
      });
      return { products: { results: [tour("Visita ejemplo con guía por el casco histórico", 18, 4.7, 940), tour("Cata de muestra en bodega", 34, 4.8, 310), tour("Taller ficticio de cocina", 52, 4.9, 41)] } };
    }
    if (q.get("engine") === "google_maps") {
      const food = q.get("q")!.startsWith("restaurantes");
      const place = (title: string, type: string, rating: number, reviews: number, price?: string) => ({ title, type, rating, reviews, price, address: "Calle Ejemplo, 1", phone: "+34 000 000 000", website: "https://lugar.example/" });
      return { local_results: food
        ? [place("Taberna Ejemplo", "Restaurante andaluz", 4.6, 2100, "€€"), place("Mesón Muestra", "Restaurante", 4.4, 890, "€"), place("Casa Ficticia", "Restaurante de tapas", 4.5, 1500, "€€"), place("Bar Recién Abierto", "Bar", 5, 4)]
        : [place("Museo Ejemplo", "Museo", 4.7, 5200), place("Jardines Muestra", "Parque", 4.6, 3100), place("Mirador Ficticio", "Mirador", 4.8, 900)] };
    }
    if (q.get("engine") === "google_flights") {
      if (failing === "flights") throw new Error("sin respuesta");
      const people = Number(q.get("adults")) + Number(q.get("children") ?? 0);
      const [from, to] = [q.get("departure_id")!, q.get("arrival_id")!];
      const token = q.get("departure_token");
      if (token) {
        const d = q.get("return_date");
        const [airline, base] = token.split("|");
        return { best_flights: [{ flights: [segment(airline, "EX 900", to, from, `${d} 18:10`, `${d} 21:55`, 165)], total_duration: 165, price: Number(base) * people, type: "Round trip" }] };
      }
      const d = q.get("outbound_date");
      return {
        search_metadata: { google_flights_url: "https://www.google.com/travel/flights" },
        best_flights: [
          { flights: [segment("Aerolínea Ejemplo", "EX 101", from, to, `${d} 07:15`, `${d} 09:05`, 170)], total_duration: 170, price: 142 * people, departure_token: "Aerolínea Ejemplo|142" },
        ],
        other_flights: [
          { flights: [segment("Vuelos Muestra", "VM 22", from, "XXX", `${d} 06:00`, `${d} 07:10`, 70), segment("Vuelos Muestra", "VM 80", "XXX", to, `${d} 11:30`, `${d} 13:40`, 190)], layovers: [{ id: "XXX", duration: 260 }], total_duration: 520, price: 96 * people, departure_token: "Vuelos Muestra|96" },
          { flights: [segment("Ficticia Air", "FA 7", from, to, `${d} 11:00`, `${d} 12:45`, 160)], total_duration: 160, price: 171 * people, departure_token: "Ficticia Air|171" },
          { flights: [segment("Sin Precio", "SP 1", from, to, `${d} 11:00`, `${d} 12:45`, 100)], total_duration: 100 },
        ],
      };
    }
    if (failing === "hotels") throw new Error("sin respuesta");
    const nights = Math.round((Date.parse(q.get("check_out_date")!) - Date.parse(q.get("check_in_date")!)) / 86_400_000);
    if (q.get("engine") === "booking") {
      if (failing === "booking") throw new Error("sin respuesta");
      const rooms = Number(q.get("rooms"));
      const stay = (name: string, night: number, stars: number, rating: number, reviews: number, meal_plan?: string, taxes = 0) => ({
        name, link: "https://www.booking.example/", hotel_class: stars, rating, reviews, extracted_price: night * nights * rooms, currency: "EUR",
        ...(taxes ? { extracted_taxes_and_fees: taxes } : {}), ...(meal_plan ? { meal_plan } : {}), rooms: [{ name: "Habitación Doble" }], free_cancellation: stars > 2,
      });
      const all = [
        stay("Hotel Ejemplo Mar", 118, 4, 8.8, 1830, "Desayuno incluido"), stay("Hostal Muestra", 61, 2, 7.8, 412),
        stay("Gran Hotel Ficticio", 214, 5, 9.4, 960, "Desayuno y cena incluidos", 14), stay("Hotel Sin Opiniones", 40, 3, 9.8, 3), { name: "Hotel Completo", sold_out: true },
      ];
      return { properties: q.get("nflt") === "mealplan=4" ? [] : all };
    }
    const hotel = (name: string, night: number, stars: number, rating: number, reviews: number, amenities: string[], sources: [string, number][]) => ({
      type: "hotel", name, link: "https://hotel.example/", extracted_hotel_class: stars, overall_rating: rating, reviews, amenities,
      rate_per_night: { extracted_lowest: night }, total_rate: { extracted_lowest: night * nights },
      prices: sources.map(([source, p]) => ({ source, rate_per_night: { extracted_lowest: p } })),
    });
    return {
      properties: [
        hotel("Hotel Ejemplo Mar", 118, 4, 4.4, 1830, ["Piscina", "Desayuno", "Accesible"], [["Web Uno", 118], ["Web Dos", 126]]),
        hotel("Hostal Muestra", 61, 2, 3.9, 412, ["Wi-Fi gratis"], [["Web Dos", 61], ["Web Uno", 66]]),
        hotel("Gran Hotel Ficticio", 214, 5, 4.7, 960, ["Spa", "Piscina", "Traslado al aeropuerto"], [["Web Tres", 214]]),
        hotel("Hotel Sin Opiniones", 40, 3, 4.9, 3, [], [["Web Uno", 40]]),
        { type: "hotel", name: "Hotel Completo" },
      ],
    };
  };
  return { fetchJson, calls };
}

/** Ferryhopper simulado: dos barcos por sentido, uno de ellos más caro y más rápido. */
export const fakeFerryhopper: CallTool = async (_tool, args) => {
  const { departureLocation: from, arrivalLocation: to, departureDate: date } = (args.legs as Record<string, string>[])[0];
  const option = (operator: string, dep: string, arr: string, cents: number) => ({
    id: `${operator}-${date}`,
    segments: [{
      departurePort: { name: from }, arrivalPort: { name: to }, departureDateTime: `${date}T${dep}:00+02:00`, arrivalDateTime: `${date}T${arr}:00+02:00`,
      operator: { name: operator }, vessel: { name: `Barco ${operator}` },
      accommodations: [{ type: "CABIN", expectedPrice: { totalPriceInCents: cents * 3 } }, { type: "SEAT", expectedPrice: { totalPriceInCents: cents } }],
    }],
  });
  return { legs: [{ departurePort: { name: from }, arrivalPort: { name: to }, departureDate: date, options: [option("Naviera Ejemplo", "09:00", "17:00", 4500), option("Rápidos Muestra", "12:00", "15:30", 7200)] }] };
};
