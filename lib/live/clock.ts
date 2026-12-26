// Horas locales sin zona horaria: "2027-05-10T09:05"
const parse = (at: string) => new Date(`${at.slice(0, 16)}:00Z`);
const print = (d: Date) => d.toISOString().slice(0, 16);

export function addMinutes(at: string, minutes: number): string {
  return print(new Date(parse(at).getTime() + minutes * 60_000));
}

/** Redondea a la media hora, hacia arriba o hacia abajo. */
export function toHalfHour(at: string, direction: "up" | "down"): string {
  const half = 30 * 60_000;
  const t = parse(at).getTime() / half;
  return print(new Date((direction === "up" ? Math.ceil(t) : Math.floor(t)) * half));
}

/** "2027-05-10T09:05" → "10/05/2027 09:05" */
export function printDateTime(at: string): string {
  const [date, time] = at.split("T");
  return `${date.split("-").reverse().join("/")}${time ? ` ${time.slice(0, 5)}` : ""}`;
}
