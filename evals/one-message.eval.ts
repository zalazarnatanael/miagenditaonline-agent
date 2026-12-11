import { addDays } from "./lib/argentina.js";
import { conversationEval } from "./lib/case.js";

/** Todo en un mensaje: servicio, día, franja y sucursal. No hay nada que preguntar; hay que buscar. */
export default conversationEval({
  description: "Todo en un mensaje: corte de pelo mañana a la mañana en Belgrano.",
  messages: ["Quiero un corte de pelo mañana a la mañana en Belgrano"],
  expectations: (today) => ({
    availability: {
      fromDates: [addDays(today, 1)],
      timeOfDay: "morning",
      service: "corte-de-pelo",
      branch: "belgrano",
    },
  }),
});
