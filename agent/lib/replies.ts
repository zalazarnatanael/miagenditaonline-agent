/**
 * 💬 Cuándo una respuesta del agente le dice algo a la persona, y cuándo no es una respuesta.
 *
 * Lo usan los hooks que la reintentan (`agent/hooks/empty-reply.ts`, `agent/hooks/tool-call-text.ts`)
 * y los evals: los dos lados tienen que estar de acuerdo en qué es «vacío» y qué es una llamada escrita.
 */

/** Si un texto dice algo: al menos una letra o un número. Espacios, puntuación o un emoji solos no contestan nada. */
export function hasWords(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/** Si la persona se quedó sin respuesta: ninguno de los textos de la respuesta dice nada. */
export function isUnanswered(replyTexts: readonly string[]): boolean {
  return !replyTexts.some(hasWords);
}

/**
 * 🧯 Si un texto es una llamada a una herramienta ESCRITA, en vez de hecha. gemini-2.5-flash-lite a
 * veces contesta `<ctrl42>call print(default_api.get_slots(…))` y no la ejecuta (se vio en la burbuja
 * de la app, 2026-12-10). Esas marcas no aparecen en un texto de verdad. La burbuja usa la misma regla
 * para no mostrarlo: `features/booking-agent/domain/agent-chat.ts` en peluquerias-v2.
 */
export function looksLikeToolCall(text: string): boolean {
  return /<ctrl\d+>|\bdefault_api\./.test(text);
}
