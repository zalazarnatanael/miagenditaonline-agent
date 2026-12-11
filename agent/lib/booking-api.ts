/**
 * El cliente de la API de reservas de miagendita (`/api/booking-agent/...`).
 *
 * 🔑 EL NEGOCIO SALE DEL DOMINIO, NUNCA DE UN PARÁMETRO. `BOOKING_API_BASE` es el dominio del negocio
 *    (en local, `http://demo.lvh.me:3012`) y la API resuelve de qué negocio se trata por ahí. Ninguna
 *    herramienta recibe un «negocio» que el modelo pueda llenar.
 *
 * 📌 UNA RESPUESTA DE ERROR VUELVE COMO DATO, NO COMO EXCEPCIÓN. Los 400 y 404 de la API dicen qué
 *    corregir («No hay ningún servicio «x» en este negocio»), y el modelo los puede leer y volver a
 *    preguntar bien. Lo que SÍ tira es la configuración que falta: eso no lo arregla el modelo.
 */
export async function fetchBookingApi(
  path: string,
  query: Readonly<Record<string, string | number | undefined>>,
  signal?: AbortSignal,
): Promise<unknown> {
  const base = process.env.BOOKING_API_BASE;
  const secret = process.env.BOOKING_AGENT_SECRET;
  if (!base || !secret) {
    throw new Error("Faltan BOOKING_API_BASE o BOOKING_AGENT_SECRET en el entorno del agente.");
  }

  const url = new URL(path, base);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const response = await fetch(url, { headers: { authorization: `Bearer ${secret}` }, signal });
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) return body;

  const message =
    body && typeof body === "object" && "error" in body && typeof body.error === "string"
      ? body.error
      : `La API respondió ${response.status}.`;
  return { error: message, status: response.status };
}
