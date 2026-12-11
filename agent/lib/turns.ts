import { calls, deliveries, parts, reply, turns, type ContentObservation, type SessionView } from "eve/events";
import type { TurnEvidence } from "./invented";
import { knownNames } from "./names";
import { lastSlotsCount, offeredLinks } from "./offered-links";
import { hasWords, looksLikeToolCall } from "./replies";

/**
 * 🔁 Lo que necesitan saber los hooks que corrigen un turno que terminó, leído de la sesión.
 */

/** Los hooks que arrancaron el turno con `ctx.continue()`. Vacío si lo arrancó un mensaje de la persona. */
function hooksThatStarted(view: SessionView, turnId: string): string[] {
  return deliveries(view, { turnId }).flatMap(({ source }) =>
    source !== undefined && "hook" in source && source.hook !== undefined ? [source.hook] : [],
  );
}

/**
 * Los hooks que ya corrigieron la respuesta al último mensaje de la persona, contando el turno
 * `turnId`: se recorren hacia atrás los turnos que arrancó un hook, hasta el que arrancó la persona.
 * Es lo que lee `mayCorrect` para no corregir dos veces lo mismo.
 */
export function correctionsSoFar(view: SessionView, turnId: string): string[] {
  const started = turns(view).map((turn) => turn.turnId);
  const done: string[] = [];
  for (let index = started.indexOf(turnId); index >= 0; index -= 1) {
    const hooks = hooksThatStarted(view, started[index]);
    if (hooks.length === 0) break;
    done.push(...hooks);
  }
  return done;
}

function inlineText(part: ContentObservation): string[] {
  return typeof part.value === "string" ? [part.value] : [];
}

/** Todo lo que la persona leyó en el turno, en orden: la narración (antes de una herramienta) y la respuesta. */
export function textsOfTurn(view: SessionView, turnId: string): string[] {
  return parts(view, { turnId, kind: "text" }).flatMap(inlineText);
}

/**
 * Si la respuesta del turno le dice algo a la persona.
 *
 * 📌 UNA PARTE QUE NO VINO EN LA VISTA CUENTA COMO RESPUESTA: un valor grande puede llegar como
 *    referencia (`valueRef`), y uno que no es texto (un archivo) también contesta. No se puede probar
 *    que esté vacía, y pedirle al agente que conteste algo que ya contestó es peor que no pedírselo.
 */
/**
 * Lo que necesita `inventedData` para decidir sobre un turno, sacado de la sesión. Los links, los
 * nombres y lo que trajo la última consulta salen del estado, que anotan las herramientas al
 * devolver: una salida grande puede venir por referencia y no adentro de la vista.
 */
export function turnEvidence(view: SessionView, turnId: string): TurnEvidence {
  return {
    texts: textsOfTurn(view, turnId),
    replyTexts: reply(view, turnId).flatMap(inlineText),
    calledTools: calls(view, { turnId }).map((call) => call.name),
    offeredLinks: new Set(offeredLinks.get()),
    knownNames: knownNames.get(),
    lastSlotsCount: lastSlotsCount.get(),
  };
}

export function turnAnswered(view: SessionView, turnId: string): boolean {
  return reply(view, turnId).some((part) => (typeof part.value === "string" ? hasWords(part.value) : true));
}

/** Si la respuesta del turno trae una llamada a herramienta escrita en vez de hecha. La narración no cuenta: no es la respuesta. */
export function replyHasToolCall(view: SessionView, turnId: string): boolean {
  return reply(view, turnId).some((part) => typeof part.value === "string" && looksLikeToolCall(part.value));
}
