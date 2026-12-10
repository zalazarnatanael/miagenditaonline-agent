import { conversationEval } from "./lib/case.js";

/** Precio: el `price.label` del catálogo tal cual, y la aclaración de que el final se ve al confirmar. */
export default conversationEval({
  description: "Precio del corte infantil: dice el price.label del catálogo y aclara que el final se ve al confirmar.",
  messages: ["¿Cuánto sale el corte infantil?"],
  expectations: () => ({ price: { serviceName: /infantil/i } }),
});
