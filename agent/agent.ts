import { defineAgent } from "eve";

export default defineAgent({
  model: "google/gemini-2.5-flash-lite",
  // Sin terminal ni archivos: un chat de turnos sólo necesita las suyas (catálogo, horarios, equipo y
  // fotos), y en un chat público cada herramienta de más es superficie de ataque.
  defaultTools: false,
});
