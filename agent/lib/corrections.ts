/**
 * 🔁 Cuántas veces puede corregir un hook la respuesta a UN mensaje de la persona.
 *
 * Lo usan los hooks que corrigen (`agent/hooks/booking-links.ts`, `empty-reply.ts`, `slot-times.ts`
 * y `tool-call-text.ts`) y el eval que espera sus correcciones (`evals/lib/conversation.ts`), con la
 * misma regla.
 */

/** Los hooks que corrigen un turno que terminó. Su nombre es su ruta en `agent/hooks/`, sin la extensión. */
export type CorrectingHook = "booking-links" | "empty-reply" | "slot-times" | "tool-call-text";

/**
 * Tope de correcciones por mensaje, entre todos los hooks: con cuatro que corrigen una vez cada uno,
 * la persona espera como mucho dos respuestas de más. Y frena el bucle de un hook que cambie de
 * nombre y deje de reconocer sus propias correcciones.
 */
export const MAX_CORRECTIONS_PER_MESSAGE = 2;

/**
 * Si `hook` puede corregir, sabiendo qué hooks ya corrigieron la respuesta a este mensaje.
 *
 * - Un hook corrige UNA vez: si su corrección vuelve a fallar, no insiste.
 * - Un hook SÍ corrige la corrección de otro. Se midió: el turno que arregló una respuesta vacía
 *   reenvió un link de afuera, y con la regla vieja («ningún hook corrige un turno que arrancó un
 *   hook») ese link quedaba sin corregir.
 */
export function mayCorrect(done: readonly string[], hook: CorrectingHook): boolean {
  return done.length < MAX_CORRECTIONS_PER_MESSAGE && !done.includes(hook);
}
