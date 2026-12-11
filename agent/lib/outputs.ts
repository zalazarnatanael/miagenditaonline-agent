/**
 * 🔎 Todos los textos que la salida de una herramienta trae bajo la clave `key`, estén donde estén y
 * en el orden en que aparecen. Así se sacan los `bookingUrl` de `get_slots` (`bookingUrlsIn`, en
 * `links.ts`) y los `name` de cualquier herramienta (`namesIn`, en `names.ts`).
 */
export function stringsUnder(value: unknown, key: string): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => stringsUnder(item, key));
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([name, item]) => (name === key && typeof item === "string" ? [item] : stringsUnder(item, key)));
}
