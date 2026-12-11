import { stripLinks } from "./links";
import { normalize } from "./text";

/**
 * 🗣️ Lo que el agente AFIRMA sobre la disponibilidad sin haberla consultado.
 *
 * Lo usan el hook `unbacked-availability` y los evals (`no-search-promise`, `availability-backed`),
 * con la misma regla. Se prueba sobre texto normalizado.
 */

/** «Estoy buscando…», «un segundo», «te busco…»: prometer una consulta en vez de hacerla. */
const SEARCH_PROMISES: readonly RegExp[] = [
  /\bestoy (?:buscando|revisando|consultando|chequeando|verificando|mirando|viendo|fijandome)\b/,
  // «Un segundo», «dame un momento»: sólo al arrancar la frase, para no confundirlo con «a un momento del día».
  /(?:^|[.!?¡¿,:\n]\s*)(?:(?:dame|esperame|aguardame|danos)\s+)?un\s+(?:segundo|segundito|segundos|momento|momentito|instante|ratito|minuto|minutito)\b/,
  /\b(?:te|los|las|lo|la)\s+(?:busco|consulto|reviso|chequeo|miro|averiguo|verifico)\b/,
  /\bdejame\s+(?:buscar|ver|revisar|consultar|chequear|fijarme|verificar|mirar)\b/,
  /\bvoy a\s+(?:buscar|consultar|revisar|chequear|mirar|ver|verificar|fijarme)\b/,
  /\b(?:ya|ahora|enseguida|en seguida|ahi)\s+(?:te\s+|los\s+|las\s+)?(?:busco|consulto|reviso|chequeo|miro|averiguo|verifico)\b/,
  /\bbuscando\s*(?:\.{2,}|…)/,
  /\b(?:esperame|aguardame)\b/,
];

/**
 * Sólo las promesas que no dependen de la persona. «¿Te busco un horario?» es una oferta: es la
 * pregunta que enseñan las instrucciones (el ejemplo del equipo). «Si me pasás el día, te busco…» e
 * «indicame el servicio y te busco…» tampoco prometen: no hay nada que buscar hasta que la persona
 * conteste. En la suite del 2026-12-11, 2 de las 4 correcciones de `unbacked-availability` fueron
 * por preguntas así, y en una el agente le volcó una semana de horarios a quien había preguntado la
 * dirección. Las condicionales aparecieron al repetir la decisión sobre las 291 charlas grabadas.
 *
 * 📌 Las negaciones NO se filtran así: «¿te busco a la tarde, que a la mañana no hay turnos?» afirma
 *    que no hay, aunque lo diga dentro de una pregunta.
 */
export function findSearchPromises(text: string): string[] {
  const plain = normalize(unconditionalSentences(text).join("\n"));
  return SEARCH_PROMISES.flatMap((pattern) => {
    const match = plain.match(pattern);
    return match ? [match[0].replace(/^[.!?¡¿,:\s]+/, "")] : [];
  });
}

/**
 * «Si…», «decime…», «indicame…»: lo que sigue espera a que la persona conteste. Se mira CON tildes:
 * «Sí claro, ya te busco» promete, y sin tildes empezaría con «si».
 */
const WAITS_FOR_THE_PERSON = /(?<!\p{L})(?:si\s|decime\b|indicame\b)/iu;

/**
 * Las oraciones que prometen sin esperar a la persona: las que van ANTES de la primera pregunta, y sin
 * «si…», «decime…» ni «indicame…». Lo que viene después de una pregunta depende de la respuesta: en
 * «¿Me decís qué servicio? Así te busco el horario» todavía no hay nada que buscar (suite del
 * 2026-12-11: la corrección le hizo contestar «_Se cortó_»). Los links se sacan antes, porque su `?`
 * no es una pregunta.
 */
function unconditionalSentences(text: string): string[] {
  const sentences = stripLinks(text).match(/[^.!?…\n]+[.!?…]*/g) ?? [];
  const firstQuestion = sentences.findIndex((sentence) => sentence.endsWith("?"));
  return sentences.slice(0, firstQuestion < 0 ? sentences.length : firstQuestion).filter((sentence) => !WAITS_FOR_THE_PERSON.test(sentence));
}

/**
 * 📏 DOS VARAS PARA «NO HAY LUGAR», A PROPÓSITO, y viven juntas para que no se confundan:
 *
 *   - `statesNoAvailability` es AMPLIA («no hay…», «sin…», «agotado»). Mide si la respuesta AVISA que
 *     no hay lugar cuando `get_slots` no devolvió nada (`reply-reflects-availability`): ahí perderse
 *     un aviso es peor que contar uno de más.
 *   - `findAvailabilityDenials` es ESTRICTA («no hay turnos», «no tengo disponibilidad»). Con ella
 *     CORRIGE un hook, y un falso positivo es una respuesta de más: con la amplia, cada «no hay
 *     problema» sin consultar le pediría al agente que consulte.
 */

/** «No hay horarios», «sin turnos», «agotado»: el agente avisa que no encontró lugar. La vara amplia. */
const NO_AVAILABILITY =
  /\bno (?:hay|tengo|queda|quedan|tenemos|encontre|encuentro)\b|\bsin (?:turnos|horarios|lugar|disponibilidad|cupo)\b|\bagotad|\bcomplet[oa]s?\b/;

export function statesNoAvailability(text: string): boolean {
  return NO_AVAILABILITY.test(normalize(text));
}

/**
 * La vara estricta: «no tengo disponibilidad», «no hay turnos», «está todo completo». Pasó en
 * producción (demo, 2026-12-10): a «¿a la mañana tenés?» contestó «No tengo disponibilidad… por la
 * mañana» sin llamar a `get_slots`. Sólo vale si en ESE mensaje consultó.
 */
const AVAILABILITY_DENIALS: readonly RegExp[] = [
  /\bno\s+(?:tengo|tenemos|hay|me\s+quedan?|nos\s+quedan?|quedan?)\s+(?:mas\s+)?(?:disponibilidad|turnos?|horarios?|lugar(?:es)?|cupos?)\b/,
  /\bsin\s+(?:disponibilidad|turnos|horarios)\b/,
  /\b(?:esta|estan)\s+(?:todo\s+)?(?:completos?|llenos?)\b/,
];

export function findAvailabilityDenials(text: string): string[] {
  const plain = normalize(text);
  return AVAILABILITY_DENIALS.flatMap((pattern) => {
    const match = plain.match(pattern);
    return match ? [match[0]] : [];
  });
}
