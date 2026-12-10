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

/** Anota los `bookingUrl` de una respuesta de `get_slots`. Una respuesta de error no trae ninguno. */
export function rememberOfferedLinks(output: unknown): void {
  const fresh = bookingUrlsIn(output);
  if (fresh.length === 0) return;
  const freshSet = new Set(fresh);
  offeredLinks.update((known) =>
    [...known.filter((link) => !freshSet.has(link)), ...freshSet].slice(-MAX_REMEMBERED_LINKS),
  );
}
