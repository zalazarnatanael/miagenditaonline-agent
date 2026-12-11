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

export function findSearchPromises(text: string): string[] {
  const plain = normalize(text);
  return SEARCH_PROMISES.flatMap((pattern) => {
    const match = plain.match(pattern);
    return match ? [match[0].replace(/^[.!?¡¿,:\s]+/, "")] : [];
  });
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
