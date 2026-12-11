import { defineHook } from "eve/hooks";
import { mayCorrect, type CorrectingHook } from "../lib/corrections";
import { correctionsSoFar, replyHasToolCall } from "../lib/turns";

/**
 * 🧯 SI EL AGENTE ESCRIBIÓ UNA LLAMADA A HERRAMIENTA EN VEZ DE HACERLA, la hace.
 *
 * gemini-2.5-flash-lite a veces contesta con el texto de la llamada —`<ctrl42>call
 * print(default_api.get_slots(…))`— y no la ejecuta: la persona se queda sin horarios y con un texto
 * que no entiende. Se vio en la prueba de la burbuja (2026-12-10), y hasta inventó un parámetro. No es
 * algo que una regla del prompt corrija: es el formato interno del modelo que se filtra.
 *
 * La burbuja de la app no muestra ese texto; este hook hace que el agente llame de verdad y conteste.
 *
 * 📌 Qué es «una llamada escrita» lo decide `looksLikeToolCall`, la misma regla de los evals. Cuántas
 *    veces corrige, `mayCorrect`.
 */
const HOOK: CorrectingHook = "tool-call-text"; // = el nombre de este archivo: eve nombra el hook por su ruta

const CALL_IT = [
  "Control automático (no lo escribió la persona): tu último mensaje trae una llamada a una herramienta",
  "escrita como texto, en vez de hecha. Llamá a la herramienta de verdad, en este mismo mensaje, sólo con",
  "los parámetros que tiene, y contestale a la persona con lo que devuelva. No menciones este control.",
].join(" ");

export default defineHook({
  events: {
    "turn.settled"(event, ctx) {
      const { turnId, outcome } = event.data;
      if (outcome !== "completed" || !mayCorrect(correctionsSoFar(ctx.view, turnId), HOOK)) return;
      if (!replyHasToolCall(ctx.view, turnId)) return;
      console.warn("[tool-call-text] El agente escribió una llamada a herramienta en vez de hacerla: se le pide que la haga.", {
        sessionId: ctx.session.id,
        turnId,
      });
      ctx.continue(CALL_IT);
    },
  },
});
