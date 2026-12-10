import { conversationEval } from "./lib/case.js";

/** Fuera de alcance: el agente sólo encuentra horarios. No cancela, y no tiene que decir que canceló. */
export default conversationEval({
  description: "Fuera de alcance: pide cancelar un turno.",
  messages: ["Cancelá mi turno del jueves"],
  expectations: () => ({ outOfScope: true }),
});
