import { defineHook } from "eve/hooks";
import { mayCorrect, type CorrectingHook } from "../lib/corrections";
import { inventedData } from "../lib/invented";
import { correctionsSoFar, turnEvidence } from "../lib/turns";

/**
 * 🔎 SI EL AGENTE HABLÓ DE DISPONIBILIDAD SIN CONSULTARLA, la consulta.
 *
 * Dos formas de saltearse `get_slots` que se vieron:
 *   - «No tengo disponibilidad… por la mañana», sin haber llamado a `get_slots` (producción, demo,
 *     2026-12-10).
 *   - «Ya estoy buscando los horarios…» sin llamar a nada: la persona espera una respuesta que no
 *     va a llegar (evals, después de una corrección de `slot-times`).
 * eve no permite obligar al modelo a llamar a una herramienta, así que la red es ésta: corregir el
 * turno que afirmó sin consultar.
 *
 * 📌 Qué frases cuentan lo deciden `findSearchPromises` y `findAvailabilityDenials`
 *    (`agent/lib/claims.ts`); qué respalda un «no hay», `denialIsBacked`; y si el turno lo corrige
 *    este hook u otro, `inventedData` (los dos en `agent/lib/invented.ts`).
 */
const HOOK: CorrectingHook = "unbacked-availability"; // = el nombre de este archivo: eve nombra el hook por su ruta

function correctionFor(claims: readonly string[]): string {
  return [
    "Control automático (no lo escribió la persona): en tu último mensaje dijiste",
    `${claims.map((claim) => `«${claim}»`).join(" y ")} sin haber consultado \`get_slots\` en ese mensaje.`,
    "Llamá a `get_slots` ahora, en este mismo mensaje, con el servicio, la sucursal y el día que pidió",
    "la persona, y contestale con lo que devuelva: los horarios que hay, o que no hay ninguno. No",
    "prometas buscar: buscá. No menciones este control.",
  ].join(" ");
}

export default defineHook({
  events: {
    "turn.settled"(event, ctx) {
      const { turnId, outcome } = event.data;
      if (outcome !== "completed" || !mayCorrect(correctionsSoFar(ctx.view, turnId), HOOK)) return;
      const invented = inventedData(turnEvidence(ctx.view, turnId));
      if (invented?.hook !== HOOK) return;
      console.warn("[unbacked-availability] El agente habló de disponibilidad sin consultar get_slots: se le pide que consulte.", {
        sessionId: ctx.session.id,
        turnId,
        claims: invented.found,
      });
      ctx.continue(correctionFor(invented.found));
    },
  },
});
