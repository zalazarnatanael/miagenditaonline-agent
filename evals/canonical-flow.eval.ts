import { datesForWeekday, THURSDAY } from "./lib/argentina.js";
import { conversationEval } from "./lib/case.js";

/**
 * El flujo que tiene que andar: pide un horario, el agente pregunta la sucursal, la persona
 * contesta y pide el link. Es donde se midió que el agente NUNCA mandaba el link, que olvidaba
 * «el jueves» y «a la tarde» al contestar «En Palermo», y que volcaba 19 horarios.
 */
export default conversationEval({
  description: "Flujo canónico: jueves a la tarde → sucursal → link de la primera opción.",
  messages: [
    "¿Qué tenés el jueves a la tarde para un corte de pelo?",
    "En Palermo",
    "Dale, pasame el link de la primera opción que tengas",
  ],
  expectations: (today) => ({
    availability: {
      fromDates: datesForWeekday(today, THURSDAY),
      timeOfDay: "afternoon",
      service: "corte-de-pelo",
      branch: "palermo",
      finalLink: true,
    },
  }),
});
