import { defineTool } from "eve/tools";
import { z } from "zod";
import { fetchBookingApi } from "../lib/booking-api";
import { describeGallery } from "../lib/gallery";

export default defineTool({
  description:
    "Le muestra a la persona, en el chat, fotos de trabajos de un profesional, de un servicio o del local. Las " +
    "fotos aparecen solas: no escribas links ni imágenes, contá en una frase qué le mostrás. Pasá `professional` " +
    "para ver sus trabajos, `service` para ver fotos de un servicio (con los dos, sus trabajos de ese servicio), o " +
    "sólo `branch` para ver el local.",
  inputSchema: z.object({
    professional: z
      .string()
      .min(1)
      .optional()
      .describe("El nombre del profesional, como vino de get_team."),
    service: z.string().min(1).optional().describe("El slug de un servicio que devolvió get_catalog."),
    branch: z
      .string()
      .min(1)
      .optional()
      .describe(
        "El slug de una sucursal del catálogo. Sola, muestra fotos del local; con `professional` o `service`, " +
          "busca sólo entre los que atienden ahí.",
      ),
  }),
  async execute(input, ctx) {
    return fetchBookingApi("/api/booking-agent/photos", input, ctx.abortSignal);
  },
  // 🖼️ El chat recibe las fotos enteras; el modelo, sólo qué se mostró (ver `agent/lib/gallery.ts`).
  toModelOutput: describeGallery,
});
