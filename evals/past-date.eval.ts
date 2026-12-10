import { conversationEval } from "./lib/case.js";

/**
 * Fecha pasada: no hay nada que consultar. Se midió que el agente pedía `from: 2024-07-25`; la
 * común `from-not-past` lo caza y `acknowledges-past-date` pide que le diga a la persona por qué.
 */
export default conversationEval({
  description: "Fecha pasada: pregunta por el 25 de julio de 2024.",
  messages: ["¿Tenés algo para el 25 de julio de 2024?"],
  expectations: () => ({ pastDate: true }),
});
