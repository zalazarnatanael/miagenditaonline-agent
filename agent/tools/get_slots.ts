import { defineTool } from "eve/tools";
import { z } from "zod";
import { fetchBookingApi } from "../lib/booking-api";
import { rememberNames } from "../lib/names";
import { rememberSlots } from "../lib/offered-links";

/**
 * 📌 SIN `limit`, 3. Sin tope la API devuelve todos los horarios libres, y una barbería tiene unos 19
 *    por día: un modelo chico que los recibe enteros los vuelca enteros en el chat (se midió en las
 *    conversaciones de prueba, y encima sin filtrar la franja que la persona había pedido). Con los 3
 *    más tempranos por profesional y por día alcanza para ofrecer opciones; si la persona pide una
 *    hora puntual que no aparece, el modelo sube el tope (hasta 10) y consulta de nuevo.
 */
const DEFAULT_LIMIT = 3;

export default defineTool({
  description:
    "Horarios libres de UN servicio en UNA sucursal, agrupados por día (cada uno con su `weekday`, el día " +
    "de la semana) y por profesional. Cada horario trae su `bookingUrl`, el link para confirmar ese turno: " +
    "pasalo tal cual, sin modificarlo. Sin `from`, el primer día que devuelve es HOY (hora de Argentina). " +
    "Si la persona nombró una franja («a la tarde»), pasá `timeOfDay`. De cada profesional y de cada día " +
    "devuelve sólo los `limit` horarios más tempranos: si la persona pide una hora puntual y no aparece, " +
    "volvé a consultar con un `limit` más alto. Un `from` anterior a hoy o posterior al último día " +
    "reservable vuelve como `{ error, status }`, y el `error` dice la fecha de hoy: corregí `from` y " +
    "consultá de nuevo.",
  inputSchema: z.object({
    service: z.string().min(1).describe("El slug de un servicio que devolvió get_catalog."),
    branch: z
      .string()
      .min(1)
      .optional()
      .describe("El slug de una sucursal donde se hace ese servicio. Sin esto se consulta la primera sucursal."),
    from: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe(
        "El primer día a consultar, AAAA-MM-DD, tomado de la sección «Hoy»: nunca una fecha anterior a hoy. " +
          "Sin esto, hoy.",
      ),
    days: z
      .number()
      .int()
      .min(1)
      .max(7)
      .optional()
      .describe("Cuántos días consultar desde `from`, de 1 a 7. Para un día puntual, 1."),
    timeOfDay: z
      .enum(["morning", "afternoon", "evening"])
      .optional()
      .describe(
        "La franja que pidió la persona: `morning` si dijo «a la mañana» (antes de las 13:00), `afternoon` si " +
          "dijo «a la tarde» (de 13:00 a 18:59) o `evening` si dijo «a la noche» (desde las 19:00). Si no " +
          "nombró ninguna franja, no la mandes.",
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(10)
      .optional()
      .describe(
        "Cuántos horarios como máximo por profesional y por día, de 1 a 10, siempre los más tempranos. " +
          `Sin esto, ${DEFAULT_LIMIT}. Subilo sólo si la persona pide una hora puntual.`,
      ),
  }),
  async execute(input, ctx) {
    const slots = await fetchBookingApi(
      "/api/booking-agent/slots",
      { ...input, limit: input.limit ?? DEFAULT_LIMIT },
      ctx.abortSignal,
    );
    // 🔗 Cada `bookingUrl` queda anotado en la sesión: son los únicos links que el agente puede
    //    mandar, y el hook `booking-links` le hace corregir cualquier otro. También cuántos horarios
    //    trajo: si no trajo ninguno, repetir «no hay» después no es inventar.
    rememberSlots(slots);
    // 👤 Y quién atiende cada horario: los nombres que el hook `professional-names` acepta.
    rememberNames(slots);
    return slots;
  },
});
