import { findAvailabilityDenials, findSearchPromises } from "./claims";
import type { CorrectingHook } from "./corrections";
import { unofferedLinks } from "./links";
import { unknownNames } from "./names";
import { unofferedTimes } from "./times";

/**
 * 🧭 QUÉ DATO INVENTADO CORRIGE UN TURNO, si alguno. UNA decisión para los cuatro hooks que corrigen
 * datos inventados, y para los evals que esperan sus correcciones: así no pueden separarse.
 *
 * Van en orden de daño:
 *   1. `booking-links` — un link que no salió de `get_slots` manda a la persona a cualquier lado.
 *   2. `slot-times` — un horario inventado termina en un link inventado.
 *   3. `professional-names` — un nombre inventado confunde con quién es el turno.
 *   4. `unbacked-availability` — «te busco…» sin buscar, o «no hay» sin haber mirado.
 * Si un turno tiene varios, corrige el primero: todas las correcciones terminan pidiendo consultar
 * `get_slots`, y dos correcciones del mismo turno serían dos respuestas de más (pasó en producción el
 * 2026-12-10, demo: un turno con horarios, nombres Y un link inventados).
 */
export interface TurnEvidence {
  /** Todo lo que el agente escribió en el turno: narración y respuesta. */
  readonly texts: readonly string[];
  /** Sólo la respuesta, lo que lee la persona. Los nombres y las afirmaciones se miran acá. */
  readonly replyTexts: readonly string[];
  /** Las herramientas que llamó EN ESTE turno, por nombre. */
  readonly calledTools: readonly string[];
  /** Los `bookingUrl` que devolvió `get_slots` en la charla. */
  readonly offeredLinks: ReadonlySet<string>;
  /** Los `name` que devolvieron las herramientas en la charla. */
  readonly knownNames: readonly string[];
}

export type InventedDataHook = Extract<CorrectingHook, "booking-links" | "slot-times" | "professional-names" | "unbacked-availability">;

export interface InventedData {
  readonly hook: InventedDataHook;
  /** Lo que se encontró: los links, las horas, los nombres o las frases. */
  readonly found: readonly string[];
}

export function inventedData(turn: TurnEvidence): InventedData | null {
  const links = unofferedLinks(turn.texts, turn.offeredLinks);
  if (links.length > 0) return { hook: "booking-links", found: links };
  const times = unofferedTimes(turn.texts, turn.offeredLinks);
  if (times.length > 0) return { hook: "slot-times", found: times };
  const names = unknownNames(turn.replyTexts, turn.knownNames);
  if (names.length > 0) return { hook: "professional-names", found: names };
  const claims = unbackedClaims(turn);
  if (claims.length > 0) return { hook: "unbacked-availability", found: claims };
  return null;
}

/** «Te busco…» sin haber llamado a NINGUNA herramienta, o «no hay» sin haber consultado `get_slots`, en el turno. */
function unbackedClaims(turn: TurnEvidence): string[] {
  const promises = turn.calledTools.length === 0 ? turn.replyTexts.flatMap(findSearchPromises) : [];
  const denials = turn.calledTools.includes("get_slots") ? [] : turn.replyTexts.flatMap(findAvailabilityDenials);
  return [...promises, ...denials];
}
