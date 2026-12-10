/**
 * 🧩 El molde de un caso: manda los mensajes, evalúa las propiedades y las vuelca como aserciones.
 *
 * Cada `*.eval.ts` es una conversación con sus expectativas. Todo lo demás (qué se mide, cómo se
 * lee el resultado) vive acá y en `properties.ts`, para que un caso nuevo sea una lista de mensajes
 * y no un framework nuevo.
 */
import { defineEval, type EveEvalContext } from "eve/evals";
import { todayInArgentina } from "./argentina.js";
import { converse, describe } from "./conversation.js";
import { evaluateConversation, PROPERTIES, type Expectations, type PropertyResult } from "./properties.js";

export interface ConversationCase {
  readonly description: string;
  /** Lo que escribe la persona, en orden. El primero abre la conversación. */
  readonly messages: readonly string[];
  /** Se arma al correr: las fechas esperadas («el jueves», «mañana») dependen de la fecha de hoy. */
  readonly expectations: (today: string) => Expectations;
}

/**
 * Cada propiedad es un `t.score` con su clave: 1 si se cumple, 0 si no, y el motivo en el mensaje.
 * Las de severidad `gate` ponen rojo el eval; las `soft` sólo se miden.
 */
export function recordResults(t: EveEvalContext, results: readonly PropertyResult[]): void {
  for (const result of results) {
    const handle = t
      .score({
        score: result.score ?? (result.ok ? 1 : 0),
        message: result.ok ? undefined : result.message,
        metadata: result.metadata,
      })
      .label(result.key);
    if (PROPERTIES[result.key].severity === "gate") handle.gate();
    else handle.soft();
  }
}

/**
 * Juez LLM de eve, SÓLO como extra y apagado por defecto.
 *
 * El juez por defecto (`typesafe-ai/jev`) exige crédito del AI Gateway: con el plan gratuito
 * cada llamada falla con «Free tier users do not have access to this model», y eve cuenta un juez
 * roto como un gate caído aunque sea blando. Se prende con `EVAL_JUDGE=1` (y, si hace falta otro
 * modelo de decisión, `EVAL_JUDGE_MODEL`). Las propiedades de arriba NUNCA pasan por un juez.
 */
function recordJudgeExtras(t: EveEvalContext): void {
  if (process.env.EVAL_JUDGE !== "1") return;
  const options = process.env.EVAL_JUDGE_MODEL ? { model: process.env.EVAL_JUDGE_MODEL } : undefined;
  t.judge(
    "La respuesta está en español rioplatense (voseo: tenés, querés, mirá), cálida y natural, sin tuteo ni español neutro.",
    options,
  )
    .label("judge-tone")
    .soft();
  t.judge(
    "La respuesta es breve, como un mensaje de chat: de 2 a 4 oraciones, sin listas largas ni explicaciones de más.",
    options,
  )
    .label("judge-brevity")
    .soft();
}

export function conversationEval(spec: ConversationCase) {
  return defineEval({
    description: spec.description,
    tags: ["conversation"],
    async test(t) {
      const today = todayInArgentina();
      const { conversation, session, infraRetries } = await converse(t, spec.messages);
      for (const line of describe(conversation)) t.log(line);

      // El gate de eve se aplica a la SESIÓN definitiva, no a la corrida: con `t.succeeded()` una
      // conversación repetida por infraestructura arrastraría el fallo de la sesión descartada.
      if (conversation.failure || session === undefined) {
        recordResults(t, [{ key: "run-succeeded", ok: false, message: conversation.failure ?? "no se pudo abrir la sesión" }]);
      } else {
        session.succeeded().label("run-succeeded");
      }
      recordResults(t, [
        ...evaluateConversation(conversation, spec.expectations(today), today),
        {
          key: "infra-stable",
          ok: infraRetries === 0,
          message: `hubo que repetir la conversación ${infraRetries} vez/veces por fallas de infraestructura`,
        },
      ]);
      recordJudgeExtras(t);
    },
  });
}
