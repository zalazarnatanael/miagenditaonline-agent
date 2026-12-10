import { defineTool } from "eve/tools";
import { z } from "zod";
import { fetchBookingApi } from "../lib/booking-api";

export default defineTool({
  description:
    "Lista los servicios del negocio (nombre, slug, duración y precio), sus sucursales abiertas y en qué " +
    "sucursales se hace cada servicio. Llamala antes de hablar de servicios, precios o sucursales.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    return fetchBookingApi("/api/booking-agent/catalog", {}, ctx.abortSignal);
  },
});
