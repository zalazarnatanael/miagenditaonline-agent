import { defineState } from "eve/context";
import { stripLinks } from "./links";
import { normalize } from "./text";
import { extractTimes } from "./times";

/**
 * 👤 Los nombres que puede usar el agente, y los que inventó.
 *
 * Conocido es cualquier `name` que haya devuelto una herramienta: `get_catalog` (el negocio, sus
 * sucursales y servicios), `get_slots` (quién atiende cada horario) o `get_team`. Lo usan el hook
 * `professional-names` y la compuerta `professionals-from-api` de los evals, con la misma regla.
 *
 * Pasó en producción (demo, 2026-12-10): ofreció a «Juan Cruz» y a «Marcos», que no existen. En los
 * evals, «Leo» y «Martina» con horarios reales, y «<Profesional A>», el marcador de las instrucciones.
 */

const MAX_REMEMBERED_NAMES = 300;

export const knownNames = defineState<readonly string[]>("miagendita.known-names", () => []);

/** Todos los `name` de una salida, estén donde estén. */
export function namesIn(output: unknown): string[] {
  if (Array.isArray(output)) return output.flatMap(namesIn);
  if (typeof output !== "object" || output === null) return [];
  return Object.entries(output).flatMap(([key, value]) => (key === "name" && typeof value === "string" ? [value] : namesIn(value)));
}

export function rememberNames(output: unknown): void {
  const fresh = namesIn(output);
  if (fresh.length === 0) return;
  knownNames.update((known) => [...new Set([...known, ...fresh])].slice(-MAX_REMEMBERED_NAMES));
}

/** Lo que encabeza una línea con horarios y no es una persona: días, franjas, rótulos. */
const NOT_PEOPLE = new Set([
  "hoy", "manana", "pasado manana", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo",
  "a la manana", "por la manana", "a la tarde", "por la tarde", "a la noche", "por la noche", "tarde", "noche",
  "turno", "turnos", "horario", "horarios", "opcion", "opciones", "disponibilidad", "sucursal", "sucursales",
]);

const NAME = "[A-ZÁÉÍÓÚÑ][\\p{L}'.]*(?:\\s+[A-ZÁÉÍÓÚÑ][\\p{L}'.]*){0,3}";
/** El rótulo de una línea de oferta: «• Camila Rossi: 14:45 o 15:00». */
const OFFER_LINE = new RegExp(`^\\s*(?:[•*\\-]\\s*)?(${NAME})\\s*:`, "u");
/** «Con X», en una línea que tiene una hora: «a las 16:00 con Marcos». */
const WITH_NAME = new RegExp(`\\bcon\\s+(${NAME})`, "gu");
/**
 * Un marcador de plantilla que se filtró: «<Profesional A>». Un `<dominio.com>` no lo es, y
 * `<ctrl42>` tampoco: es un token de control del modelo, y de esa falla se ocupa `tool-call-text`.
 */
const PLACEHOLDER = /<(?!ctrl\d+>)([\p{L}][^<>\n.]{0,39})>/gu;

/** Los nombres que un texto le da a quien atiende, sin repetir. */
export function offeredNames(text: string): string[] {
  const found: string[] = [];
  for (const raw of stripLinks(text).split("\n")) {
    const line = raw.replace(/\*\*/g, "");
    for (const match of line.matchAll(PLACEHOLDER)) found.push(`<${match[1]}>`);
    if (extractTimes(line).length === 0) continue;
    const label = line.match(OFFER_LINE)?.[1];
    if (label) found.push(label);
    for (const match of line.matchAll(WITH_NAME)) found.push(match[1]);
  }
  return [...new Set(found.map((name) => name.trim()))];
}

function words(text: string): string[] {
  return normalize(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** «Nicolás» vale por «Nicolás Ferreyra», y «Palermo» por «Estudio Demo 📍 Palermo»: todas sus palabras están en un nombre conocido. */
function isKnown(name: string, known: readonly string[]): boolean {
  if (NOT_PEOPLE.has(normalize(name))) return true;
  const own = words(name);
  return own.length === 0 || known.some((knownName) => own.every((word) => words(knownName).includes(word)));
}

/** Los nombres de `texts` que no salieron de ninguna herramienta, sin repetir. Un marcador `<…>` nunca es conocido. */
export function unknownNames(texts: readonly string[], known: readonly string[]): string[] {
  return [...new Set(texts.flatMap(offeredNames))].filter((name) => name.startsWith("<") || !isKnown(name, known));
}
