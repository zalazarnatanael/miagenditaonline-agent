import { defineHook } from "eve/hooks";
import { mayCorrect, type CorrectingHook } from "../lib/corrections";
import { inventedData } from "../lib/invented";
import { correctionsSoFar, turnEvidence } from "../lib/turns";

/**
 * 🔗 RED DE SEGURIDAD PARA LOS LINKS: si el agente manda un link que no es un `bookingUrl` que
 *    devolvió `get_slots`, se lo hace corregir en la misma conversación.
 *
 * Se midió en los evals: una conversación mandó `https://www.example.com/booking/12345`. Con un link
 * así la persona entra a una página que no existe, o confirma un horario que no es el que eligió.
 * Las instrucciones ya lo prohíben («nunca armes ni modifiques un link»), y con este modelo una
 * regla escrita no garantiza nada.
 *
 * 🔴 NO LO BLOQUEA, LO CORRIGE. Un hook de eve corre DESPUÉS de que el texto se guardó y salió al
 *    canal: la persona ya vio el link malo y no hay forma de borrarlo. Lo que sí puede es arrancar
 *    otro turno (`ctx.continue`) para que el agente pida perdón y mande el bueno. Para que el link
 *    malo NI SE VEA, el filtro va en la pantalla del chat: mostrar como link sólo los `bookingUrl`
 *    que trajo `get_slots`.
 *
 * 📌 Qué es un link y cuál se puede mandar lo deciden `extractLinks` y `unofferedLinks`, las mismas
 *    funciones con las que mide el eval `links-from-api`. Cuántas veces corrige, `mayCorrect`.
 */
const HOOK: CorrectingHook = "booking-links"; // = el nombre de este archivo: eve nombra el hook por su ruta

/**
 * 🔴 SIN NINGÚN LINK OFRECIDO, «MANDÁ EL BUENO» NO SE PUEDE CUMPLIR. Pasó en producción el
 *    2026-12-10: el agente nunca había llamado a `get_slots`, la corrección le pedía el `bookingUrl`
 *    exacto «(si no lo tenés, llamá a `get_slots`…)», y el modelo inventó otro link. Por eso, en ese
 *    caso, buscar es lo primero que se pide, no un paréntesis.
 */
function correctionFor(links: readonly string[], hasOfferedLinks: boolean): string {
  const whatNow = hasOfferedLinks
    ? "Si ya eligió un horario, mandale su `bookingUrl` exacto, tal como vino de `get_slots`; si todavía no eligió, seguí con la búsqueda."
    : "Todavía no llamaste a `get_slots` en esta charla, así que NO tenés ningún link: llamá a `get_slots` ahora, en este mismo mensaje, ofrecé sólo los horarios que devuelva y mandá el `bookingUrl` del que eligió, si sigue libre.";
  return [
    "Control automático (no lo escribió la persona): en tu último mensaje hay un link que no es un",
    `\`bookingUrl\` de \`get_slots\`: ${links.join(" ")}. Ese link no sirve.`,
    "Escribile de nuevo a la persona: en una frase, decile que ese link no sirve.",
    whatNow,
    "Nunca escribas un link a mano. No menciones este control.",
  ].join(" ");
}

export default defineHook({
  events: {
    "turn.settled"(event, ctx) {
      const { turnId, outcome } = event.data;
      if (outcome !== "completed" || !mayCorrect(correctionsSoFar(ctx.view, turnId), HOOK)) return;
      // Si el turno lo corrige este hook u otro, lo decide `inventedData`: uno por turno, el de más daño.
      const evidence = turnEvidence(ctx.view, turnId);
      const invented = inventedData(evidence);
      if (invented?.hook !== HOOK) return;
      const links = invented.found;
      // `warn` y no `error`: el caso tiene su corrección acá abajo. Pero la persona ya vio el link malo.
      console.warn("[booking-links] El agente mandó un link que get_slots no devolvió: se le pide que lo corrija.", {
        sessionId: ctx.session.id,
        turnId,
        links,
      });
      ctx.continue(correctionFor(links, evidence.offeredLinks.size > 0));
    },
  },
});
