import { defineHook } from "eve/hooks";
import { mayCorrect, type CorrectingHook } from "../lib/corrections";
import { inventedData } from "../lib/invented";
import { correctionsSoFar, turnEvidence } from "../lib/turns";

/**
 * 👤 SI EL AGENTE NOMBRÓ A ALGUIEN QUE NO DEVOLVIÓ NINGUNA HERRAMIENTA, lo corrige.
 *
 * Pasó en producción (demo, 2026-12-10): ofreció a «Juan Cruz» y a «Marcos», que no existen. En los
 * evals, a «Leo» y a «Martina», y otra vez escribió «<Profesional A>»: el marcador de las
 * instrucciones, tal cual.
 *
 * 📌 Medido el 2026-12-11 sobre las 291 charlas grabadas de los evals: hubo 8 turnos con nombres
 *    inventados, y los 8 traían también horas o links inventados, que corrigen primero `slot-times` o
 *    `booking-links`. Este hook corrige solo cuando las horas y el link son reales y los nombres no.
 *    Todavía no pasó: es la red para cuando pase.
 *
 * 📌 Qué es un nombre inventado lo decide `unknownNames` (`agent/lib/names.ts`); si el turno lo
 *    corrige este hook u otro, `inventedData`. Las dos, iguales en los evals.
 */
const HOOK: CorrectingHook = "professional-names"; // = el nombre de este archivo: eve nombra el hook por su ruta

function correctionFor(names: readonly string[]): string {
  return [
    "Control automático (no lo escribió la persona): en tu último mensaje nombraste a quien atiende con",
    `nombres que no devolvió ninguna herramienta: ${names.join(", ")}. Esa gente no existe en este negocio.`,
    "Escribile de nuevo a la persona con los nombres tal como vienen en `get_slots` (llamalo ahora si",
    "no los tenés) y ofrecé sólo esos horarios. No inventes nombres. No menciones este control.",
  ].join(" ");
}

export default defineHook({
  events: {
    "turn.settled"(event, ctx) {
      const { turnId, outcome } = event.data;
      if (outcome !== "completed" || !mayCorrect(correctionsSoFar(ctx.view, turnId), HOOK)) return;
      const invented = inventedData(turnEvidence(ctx.view, turnId));
      if (invented?.hook !== HOOK) return;
      console.warn("[professional-names] El agente nombró a alguien que ninguna herramienta devolvió: se le pide que lo corrija.", {
        sessionId: ctx.session.id,
        turnId,
        names: invented.found,
      });
      ctx.continue(correctionFor(invented.found));
    },
  },
});
