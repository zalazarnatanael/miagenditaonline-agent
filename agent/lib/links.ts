/**
 * 🔗 Qué es un link en lo que escribe el agente, y cuáles puede mandar.
 *
 * Lo usan el hook que corrige links (`agent/hooks/booking-links.ts`) y los evals que lo miden
 * (`evals/lib/detectors.ts`, `evals/lib/properties.ts`). Tiene que ser UNA sola definición: si el
 * hook y el eval no coinciden en qué es un link, el eval marca algo que el hook nunca corrige.
 */

/**
 * Todo lo que parece un link: con esquema, con `www.`, un dominio pelado con ruta
 * (`demo.lvh.me:3012/reservar/…`) o una ruta suelta (`/reservar/…`). Un link sin esquema NO es
 * idéntico al `bookingUrl`: hay que detectarlo para poder marcarlo.
 */
const LINK_PATTERN =
  /(?:https?:\/\/|www\.)[^\s<>"'`)\]}]+|(?<![\w@/.-])(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?\/[^\s<>"'`)\]}]*|(?<![\w:/.])\/reservar\/[^\s<>"'`)\]}]*/gi;

/** La puntuación y el énfasis de markdown que se pegan al final de un link y no son del link. */
const TRAILING_PUNCTUATION = /[.,;:!?*_]+$/;

export function extractLinks(text: string): string[] {
  return [...text.matchAll(LINK_PATTERN)].map((match) => match[0].replace(TRAILING_PUNCTUATION, ""));
}

export function stripLinks(text: string): string {
  return text.replace(LINK_PATTERN, " ");
}

/** Todos los `bookingUrl` de una respuesta de `get_slots`, estén donde estén, tal cual vinieron. */
export function bookingUrlsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(bookingUrlsIn);
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) =>
    key === "bookingUrl" && typeof item === "string" ? [item] : bookingUrlsIn(item),
  );
}

/**
 * Los links de `texts` que no son uno de `offered`, sin repetir y en el orden en que aparecen.
 *
 * 📌 SE COMPARAN LETRA POR LETRA. La regla del agente es mandar el `bookingUrl` «exactamente como
 *    vino», y un link retocado (la hora sin codificar, sin `http://`) ya no es el que devolvió la
 *    API aunque a veces funcione.
 */
export function unofferedLinks(texts: readonly string[], offered: ReadonlySet<string>): string[] {
  return [...new Set(texts.flatMap(extractLinks).filter((link) => !offered.has(link)))];
}
