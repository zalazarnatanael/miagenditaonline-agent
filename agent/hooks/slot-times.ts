import { defineHook } from "eve/hooks";
import { mayCorrect, type CorrectingHook } from "../lib/corrections";
import { offeredLinks } from "../lib/offered-links";
import { timesToCorrect } from "../lib/times";
import { correctionsSoFar, textsOfTurn } from "../lib/turns";

/**
 * 🕐 SI EL AGENTE OFRECIÓ HORARIOS QUE NO SALIERON DE `get_slots`, los busca de verdad.
 *
 * Pasó en producción el 2026-12-10, en el demo. A «mañana» contestó «Juan Cruz: 16:00 o 17:00 ·
 * Marcos: 15:00 o 16:00» sin haber llamado NUNCA a `get_slots`: profesionales y horarios inventados.
 * Cuando la persona eligió, mandó un link inventado (`google.com`); `booking-links` lo cazó y la
 * corrección inventó otro. El link era el síntoma: sin `get_slots` no hay link verdadero que mandar.
 * Este hook corta la falla un turno antes, en la oferta.
 *
 * 📌 Qué horas corrige lo decide `timesToCorrect` (`agent/lib/times.ts`), la misma regla de los
 *    evals. Cuántas veces, `mayCorrect`.
 */
const HOOK: CorrectingHook = "slot-times"; // = el nombre de este archivo: eve nombra el hook por su ruta

function correctionFor(times: readonly string[]): string {
  return [
    "Control automático (no lo escribió la persona): en tu último mensaje mencionaste horarios que no",
    `salieron de \`get_slots\`: ${times.join(", ")}. Si los ofreciste como libres, no son reales.`,
    "Llamá a `get_slots` ahora, en este mismo mensaje, con el servicio, la sucursal y el día que pidió",
    "la persona, y ofrecé sólo los horarios y profesionales que devuelva; si no devuelve ninguno, decilo.",
    "No inventes horarios, profesionales ni links. No menciones este control.",
  ].join(" ");
}

export default defineHook({
  events: {
    "turn.settled"(event, ctx) {
      const { turnId, outcome } = event.data;
      if (outcome !== "completed" || !mayCorrect(correctionsSoFar(ctx.view, turnId), HOOK)) return;
      const times = timesToCorrect(textsOfTurn(ctx.view, turnId), new Set(offeredLinks.get()));
      if (times.length === 0) return;
      console.warn("[slot-times] El agente mencionó horarios que get_slots no devolvió: se le pide que los busque.", {
        sessionId: ctx.session.id,
        turnId,
        times,
      });
      ctx.continue(correctionFor(times));
    },
  },
});
