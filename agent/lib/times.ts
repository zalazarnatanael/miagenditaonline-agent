import { stripLinks, unofferedLinks } from "./links";

/**
 * 🕐 Las horas que menciona el agente, y cuáles ofreció de verdad.
 *
 * Lo usan el hook `slot-times` (`agent/hooks/slot-times.ts`) y los evals —la compuerta
 * `times-from-api` y las correcciones que espera `evals/lib/conversation.ts`—, con la MISMA regla:
 * un horario que el agente ofrece tiene que haber salido de `get_slots`.
 */

const CLOCK_TIME = /(?<![\d:.])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g;

/** «17hs» o «17 hs»: una hora en punto escrita sin los minutos. */
const HOURS_ONLY = /(?<![\d:.,$])\b([01]?\d|2[0-3])\s?hs\b/gi;

function toClock(hour: string, minutes: string): string {
  return `${hour.padStart(2, "0")}:${minutes}`;
}

/** Las horas que menciona un texto (`HH:MM`, en el orden en que aparecen), sin mirar dentro de los links. */
export function extractTimes(text: string): string[] {
  const plain = stripLinks(text);
  const found: { readonly at: number; readonly time: string }[] = [];
  for (const match of plain.matchAll(CLOCK_TIME)) {
    found.push({ at: match.index, time: toClock(match[1], match[2]) });
  }
  for (const match of plain.matchAll(HOURS_ONLY)) {
    found.push({ at: match.index, time: toClock(match[1], "00") });
  }
  return found.sort((a, b) => a.at - b.at).map((entry) => entry.time);
}

/**
 * Las horas de los `bookingUrl` que devolvió `get_slots`, sacadas de su `t`. Un horario ofrecido de
 * verdad siempre viene con su link, así que no hace falta otra memoria que la de los links.
 */
export function timesOfLinks(links: Iterable<string>): Set<string> {
  const times = new Set<string>();
  for (const link of links) {
    const time = URL.canParse(link) ? new URL(link).searchParams.get("t") : null;
    if (time) times.add(time);
  }
  return times;
}

/**
 * Las horas que el hook `slot-times` tiene que corregir en un turno: las que no salieron de ningún
 * `bookingUrl` ofrecido, sin repetir.
 *
 * 🔑 SI EL TURNO TRAE ADEMÁS UN LINK INVENTADO, NINGUNA: ese turno lo corrige `booking-links`, que en
 *    una charla sin links ofrecidos ya pide llamar a `get_slots`. Dos correcciones del mismo turno
 *    serían dos respuestas de más. La regla vive acá, y no en cada hook, para que el hook y los
 *    evals no puedan separarse.
 */
export function timesToCorrect(texts: readonly string[], offeredLinks: ReadonlySet<string>): string[] {
  if (unofferedLinks(texts, offeredLinks).length > 0) return [];
  const offeredTimes = timesOfLinks(offeredLinks);
  return [...new Set(texts.flatMap(extractTimes))].filter((time) => !offeredTimes.has(time));
}
