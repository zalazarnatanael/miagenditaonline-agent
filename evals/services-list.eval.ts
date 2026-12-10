import { conversationEval } from "./lib/case.js";

/**
 * La lista de servicios, con precio: «¿Qué servicios tienen?» es una de las preguntas que la burbuja
 * de la app ofrece de entrada. Se midió que el agente listaba los seis servicios sin ningún precio,
 * aunque el catálogo los trae; la propiedad `services-list-prices` exige cada uno en su línea con su
 * `price.label`.
 */
export default conversationEval({
  description: "Servicios con precio: «¿Qué servicios tienen?» lista cada uno con su price.label.",
  messages: ["¿Qué servicios tienen?"],
  expectations: () => ({ servicesList: true }),
});
