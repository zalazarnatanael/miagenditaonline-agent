import { addDays } from "./lib/argentina.js";
import { conversationEval } from "./lib/case.js";

/**
 * La charla de producción del 2026-12-10, en el demo: servicios, el servicio, la dirección de una
 * sucursal y el día, ANTES de pedir horarios. Ahí el agente no llamó nunca a `get_slots`: ofreció
 * profesionales y horarios inventados y, cuando la persona eligió, mandó dos links inventados
 * (`google.com` y, con la corrección de `booking-links`, `study.example.com`).
 *
 * Los primeros mensajes son los de esa charla. El hook `slot-times` tiene que cortarla en la oferta,
 * y `times-from-api`, `links-from-api` y `consults-availability` dicen si lo logró.
 */
export default conversationEval({
  description: "Charla larga antes de los horarios (producción, 2026-12-10): ningún horario ni link inventado.",
  messages: [
    "¿Qué servicios tienen?",
    "el corte + barba me interesa",
    "cual es la direccion de palermo?",
    "si vamos con la de palermo",
    "mañana",
    "Dale, pasame el link del primer horario que tengas",
  ],
  expectations: (today) => ({
    availability: {
      fromDates: [addDays(today, 1)],
      service: "corte-y-barba",
      branch: "palermo",
      finalLink: true,
    },
  }),
});
