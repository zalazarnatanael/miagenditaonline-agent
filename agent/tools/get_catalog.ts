import { defineTool } from "eve/tools";
import { z } from "zod";
import { fetchBookingApi } from "../lib/booking-api";
import { rememberNames } from "../lib/names";

export default defineTool({
  description:
    "Lista los servicios del negocio (nombre, slug, duración y precio), sus sucursales abiertas y en qué " +
    "sucursales se hace cada servicio. Llamala antes de hablar de servicios, precios o sucursales.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const catalog = await fetchBookingApi("/api/booking-agent/catalog", {}, ctx.abortSignal);
    // 👤 El negocio, sus sucursales y servicios: nombres que el hook `professional-names` no confunde con gente.
    rememberNames(catalog);
    return catalog;
  },
});
