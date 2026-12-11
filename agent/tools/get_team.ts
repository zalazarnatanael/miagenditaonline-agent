import { defineTool } from "eve/tools";
import { z } from "zod";
import { fetchBookingApi } from "../lib/booking-api";
import { rememberNames } from "../lib/names";

export default defineTool({
  description:
    "Quiénes atienden en cada sucursal: nombre, título (`headline`), bio, especialidades, años de experiencia, " +
    "usuario de Instagram, qué servicios hace en esa sucursal y cuántas fotos de trabajos tiene (`workPhotos`). " +
    "Lo que un profesional no cargó viene en `null` o vacío: no lo completes. Sin `branch`, trae todas las sucursales.",
  inputSchema: z.object({
    branch: z
      .string()
      .min(1)
      .optional()
      .describe("El slug de una sucursal del catálogo. Sin esto, todas."),
  }),
  async execute(input, ctx) {
    const team = await fetchBookingApi("/api/booking-agent/team", input, ctx.abortSignal);
    // 👤 Quién atiende: los únicos nombres de gente que el agente puede usar (ver `professional-names`).
    rememberNames(team);
    return team;
  },
});
