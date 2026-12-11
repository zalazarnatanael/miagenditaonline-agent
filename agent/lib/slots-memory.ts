import { defineState } from "eve/context";
import { bookingUrlsIn } from "./links";

/**
 * 🔗 LOS LINKS QUE EL AGENTE PUEDE MANDAR EN ESTA SESIÓN: los `bookingUrl` que devolvió `get_slots`.
 *
 * Los anota la herramienta apenas recibe la respuesta, y los lee el hook `booking-links`.
 *
 * 📌 NO SE LEEN DEL `ctx.view` DEL HOOK, aunque ahí estén las llamadas. Esa vista es una foto
 *    operativa: puede soltar llamadas viejas y dejar afuera las respuestas grandes («Scope and
 *    completeness», en los docs de eve). Un link bueno de hace tres mensajes no puede parecer
 *    inventado, y el estado de la sesión no se pierde.
 *
 * 📌 TIENE TOPE. Cada consulta suma hasta 70 links (10 por profesional, 7 días) y el estado se
 *    guarda en cada paso de la sesión. Se quedan los más recientes: un link de hace 200 opciones ya
 *    no es el que la persona está eligiendo.
 */
const MAX_REMEMBERED_LINKS = 200;

export const offeredLinks = defineState<readonly string[]>("miagendita.offered-links", () => []);

/**
 * Cuántos horarios trajo el ÚLTIMO `get_slots` de la charla; `null` si todavía no consultó o si volvió
 * con error. Con `0`, un «no hay» que repite esa consulta en el mensaje siguiente no inventa nada
 * (`denialIsBacked`, en `invented.ts`).
 */
export const lastSlotsCount = defineState<number | null>("miagendita.last-slots-count", () => null);

/** Cuántos horarios trae una respuesta de `get_slots`. Un error es `null`: no dice que no haya lugar. */
export function slotsCountOf(output: unknown): number | null {
  if (typeof output === "object" && output !== null && "error" in output) return null;
  return bookingUrlsIn(output).length;
}

/** Anota una respuesta de `get_slots`: cuántos horarios trajo y sus `bookingUrl`. Una de error no trae ninguno. */
export function rememberSlots(output: unknown): void {
  lastSlotsCount.update(() => slotsCountOf(output));
  const fresh = bookingUrlsIn(output);
  if (fresh.length === 0) return;
  const freshSet = new Set(fresh);
  offeredLinks.update((known) =>
    [...known.filter((link) => !freshSet.has(link)), ...freshSet].slice(-MAX_REMEMBERED_LINKS),
  );
}
