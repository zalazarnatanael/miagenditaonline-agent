import { defineEvalConfig } from "eve/evals";
import { prepareBookingEnvironment } from "./lib/booking-env.js";
import { suiteSummaryReporter } from "./lib/summary-reporter.js";

export default defineEvalConfig({
  /**
   * El modelo no es determinista: una conversación que sale bien una vez no prueba nada. Cada caso
   * corre 4 veces (6 casos × 4 = 24 conversaciones) y el resumen da la TASA de cada aserción.
   * Se pisa con `pnpm eval --repeat <n>`.
   */
  repeat: 4,
  /**
   * 🚦 El AI Gateway limita a `google/gemini-2.5-flash-lite` a ~5 pedidos por minuto en este plan.
   *    `lib/rate-gate.ts` reparte ese presupuesto entre las conversaciones (apagable con
   *    `EVAL_MODEL_RPM=0`); con eso, cuántas corren a la vez importa poco. Y si un turno cae igual
   *    (otros usan el mismo cupo), `converse` espera y repite la conversación entera.
   */
  maxConcurrency: 3,
  // Una conversación de 3 turnos tarda ~15 s; esperando presupuesto y repitiéndose por el límite, minutos.
  timeoutMs: 600_000,
  setup: prepareBookingEnvironment,
  reporters: [suiteSummaryReporter()],
});
