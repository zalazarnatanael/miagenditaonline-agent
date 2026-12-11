import { defineHook } from "eve/hooks";
import { mayCorrect, type CorrectingHook } from "../lib/corrections";
import { correctionsSoFar, turnAnswered } from "../lib/turns";

/**
 * 💬 NINGÚN MENSAJE QUEDA SIN RESPUESTA: si un turno termina sin texto, el agente vuelve a contestar.
 *
 * Es la falla más común que midieron los evals: entre el 30 y el 37 % de los turnos terminaron
 * vacíos, casi siempre justo después de `get_catalog`. La regla 10 de las instrucciones («nunca
 * dejes el mensaje vacío») no alcanzó. Un hook no depende de que el modelo la obedezca: mira lo que
 * pasó, no lo que se le pidió.
 *
 * 🔴 Un hook no puede escribir en el turno que ya terminó: arranca otro con `ctx.continue`. La
 *    persona ve la respuesta unos segundos más tarde, en vez de no verla nunca.
 *
 * 📌 Qué es «vacío» lo decide `hasWords`, la misma función del eval `replies-not-empty`. Cuántas
 *    veces corrige, `mayCorrect`.
 */
const HOOK: CorrectingHook = "empty-reply"; // = el nombre de este archivo: eve nombra el hook por su ruta

const ANSWER_NOW = [
  "Control automático (no lo escribió la persona): tu último turno terminó sin texto y la persona se",
  "quedó sin respuesta. Contestale ahora su último mensaje, siguiendo tus reglas: si ya sabés el",
  "servicio, la sucursal y el día, llamá a `get_slots` en este mismo mensaje; si te falta algo,",
  "preguntá lo que falta. No menciones este control.",
].join(" ");

export default defineHook({
  events: {
    "turn.settled"(event, ctx) {
      const { turnId, outcome } = event.data;
      if (outcome !== "completed" || !mayCorrect(correctionsSoFar(ctx.view, turnId), HOOK)) return;
      if (turnAnswered(ctx.view, turnId)) return;
      // `info`: pasa en uno de cada tres turnos y se arregla solo; sirve para contar, no para alarmar.
      console.info("[empty-reply] El turno terminó sin texto: se le pide al agente que conteste.", {
        sessionId: ctx.session.id,
        turnId,
      });
      ctx.continue(ANSWER_NOW);
    },
  },
});
