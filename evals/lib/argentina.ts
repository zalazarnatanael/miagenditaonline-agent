/**
 * 📅 Fechas en hora de Argentina, calculadas AL CORRER el eval y nunca clavadas.
 *
 * Mismo huso y mismo formato que `agent/instructions/today.ts`: si los evals contaran los días con
 * otra vara que el agente, un «jueves» podría dar rojo o verde por una diferencia de huso y no por
 * lo que hizo el modelo.
 */
const TIME_ZONE = "America/Argentina/Buenos_Aires";

const isoInArgentina = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Jueves, tal como lo numera `Date#getUTCDay` (0 = domingo). */
export const THURSDAY = 4;

/** Hoy en Argentina, `AAAA-MM-DD`. */
export function todayInArgentina(now: Date = new Date()): string {
  return isoInArgentina.format(now);
}

/** El día `offset` contado desde `iso`. Al mediodía UTC, para que ningún huso lo corra de día. */
export function addDays(iso: string, offset: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + offset, 12)).toISOString().slice(0, 10);
}

/** Día de la semana de `iso`: 0 = domingo … 6 = sábado. */
export function weekdayOf(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
}

/**
 * Las fechas válidas para «el <día>»: la próxima vez que cae ese día contando desde mañana (1 a 7
 * días, la misma lista que ve el agente en «Hoy»). Si hoy YA es ese día, «el jueves» es ambiguo
 * (¿hoy o el que viene?): se aceptan las dos.
 */
export function datesForWeekday(today: string, weekday: number): readonly string[] {
  for (let offset = 1; offset <= 7; offset += 1) {
    const iso = addDays(today, offset);
    if (weekdayOf(iso) === weekday) return weekdayOf(today) === weekday ? [today, iso] : [iso];
  }
  throw new Error(`Ningún día de los próximos 7 cae en el día de semana ${weekday}.`);
}
