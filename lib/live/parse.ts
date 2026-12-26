// De la petición pegada al formato que ya usan el chat, el canvas y el guardado de TQuot.
import type { HotelLevel, ParsedTripInput } from "@/lib/quotes/build-quote";
import type { Assumption } from "@/lib/parser/defaults";
import type { ReadRequest, ReadResult } from "./read-request";
import { z } from "zod";
import { LiveExtraSchema, LiveMarginsSchema, LiveTripSchema, type LiveExtra, type LiveMargins } from "./trip";

export interface LiveParseInput {
  text: string;
  previousText?: string;
  previousQuestions?: string[];
  margins?: unknown;
  extras?: unknown;
}

export type LiveParseResult =
  | { status: "needs_input"; questions: string[]; partial: Partial<ParsedTripInput>; assumptions: Assumption[] }
  | { status: "ready"; parsed: ParsedTripInput; assumptions: Assumption[] };

/** Une la petición con lo que se ha dicho después. Lo último que dice el agente manda. */
export function joinRequest({ text, previousText, previousQuestions }: LiveParseInput): string {
  if (!previousText) return text.trim();
  const heading = previousQuestions?.length
    ? `Respuesta del agente a: ${previousQuestions.join(" ")}`
    : "Cambio pedido después, que sustituye a lo anterior";
  return `${previousText}\n\n${heading}\n${text.trim()}`;
}

export async function parseLive(input: LiveParseInput, read: ReadRequest): Promise<LiveParseResult> {
  const text = joinRequest(input);
  const result = await read(text);
  const kept = {
    margins: LiveMarginsSchema.safeParse(input.margins).data,
    extras: z.array(LiveExtraSchema).safeParse(input.extras).data,
  };
  const assumptions = result.assumptions.map((label, i): Assumption => ({
    field: `live.${i}`,
    label,
    value: null,
    reason: "Dedúcelo o corrígelo en el chat",
  }));
  if (result.questions.length > 0) {
    const leg = result.legs[0];
    return {
      status: "needs_input",
      questions: result.questions,
      partial: { liveText: text, ...(kept.margins ? { liveMargins: kept.margins } : {}), ...(kept.extras ? { liveExtras: kept.extras } : {}), ...(leg ? { destination: leg.destination, origin: leg.origin } : {}) },
      assumptions,
    };
  }
  return { status: "ready", parsed: toParsedTripInput(result, text, kept), assumptions };
}

function toParsedTripInput(result: ReadResult, text: string, kept: { margins?: LiveMargins; extras?: LiveExtra[] }): ParsedTripInput {
  const live = LiveTripSchema.parse({ label: result.label, text, ...kept, want: result.want, legs: result.legs });
  const [first] = live.legs;
  const levels: Record<number, HotelLevel> = { 2: "budget", 3: "budget", 4: "premium", 5: "luxury" };
  return {
    origin: first.origin ?? first.destination,
    destination: live.legs.map((l) => l.destination).join(" y "),
    dates: {
      start: live.legs.map((l) => l.startDate).sort()[0],
      end: live.legs.map((l) => l.endDate).sort().at(-1)!,
    },
    passengers: {
      adults: Math.max(...live.legs.map((l) => l.adults)),
      children: Math.max(...live.legs.map((l) => l.children)),
    },
    preferences: {
      hotelLevel: levels[first.minStars ?? 0] ?? "standard",
      directFlights: live.legs.some((l) => l.directOnly),
      accessibility: live.legs.some((l) => l.accessible),
    },
    includeHotels: live.want.hotels,
    includeExperiences: live.want.activities,
    includeFlights: live.legs.some((l) => l.transport !== "none"),
    locale: "es",
    live,
  };
}
