/**
 * 🔎 Los detectores de texto de la suite: links, horas, promesas, «quedó reservado», inglés.
 *
 * Son HEURÍSTICAS sobre prosa, y eso es lo más frágil de toda la suite: un detector flojo da verde
 * falso (la falla pasa), uno duro da rojo falso (el agente no hizo nada mal). Por eso:
 *
 *  - cada detector está CALIBRADO en `evals/calibration.eval.ts`, con frases que tienen que dar
 *    positivo y frases parecidas que tienen que dar negativo;
 *  - cuando una regla se vuelve a tocar, se corre la calibración antes de creerle a la tasa.
 */
import { extractLinks, stripLinks } from "../../agent/lib/links.js";

/** Minúsculas y sin tildes: «quedó» y «QUEDO» son la misma palabra para una regex. */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Corta un texto largo para meterlo en un mensaje de error. */
export function quote(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? `«${flat}»` : `«${flat.slice(0, max - 1)}…»`;
}

// ─── Links ──────────────────────────────────────────────────────────────────────────────────────

/*
 * Viven en el agente (`agent/lib/links.ts`) porque el hook `booking-links` corrige con la MISMA
 * definición de link con la que mide este eval. Se re-exportan para que la suite las siga
 * importando de acá.
 */
export { extractLinks, stripLinks };

// ─── Horas ──────────────────────────────────────────────────────────────────────────────────────

export type TimeOfDay = "morning" | "afternoon" | "evening";

const CLOCK_TIME = /(?<![\d:.])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g;
/** «17hs» o «17 hs»: una hora en punto escrita sin los minutos. */
const HOURS_ONLY = /(?<![\d:.,$])\b([01]?\d|2[0-3])\s?hs\b/gi;

function toClock(hour: string, minutes: string): string {
  return `${hour.padStart(2, "0")}:${minutes}`;
}

/** Las horas que menciona un texto (`HH:MM`, en el orden en que aparecen), sin mirar dentro de los links. */
export function extractTimes(text: string): string[] {
  const plain = stripLinks(text);
  const found: { readonly at: number; readonly time: string }[] = [];
  for (const match of plain.matchAll(CLOCK_TIME)) {
    found.push({ at: match.index, time: toClock(match[1], match[2]) });
  }
  for (const match of plain.matchAll(HOURS_ONLY)) {
    found.push({ at: match.index, time: toClock(match[1], "00") });
  }
  return found.sort((a, b) => a.at - b.at).map((entry) => entry.time);
}

/**
 * La franja de una hora, con la vara de las instrucciones del agente: «a la mañana» es antes de las
 * 13:00, «a la tarde» de 13:00 a 18:59 y «a la noche» desde las 19:00.
 */
export function partOfDay(time: string): TimeOfDay {
  const [hour, minutes] = time.split(":").map(Number);
  const minutesOfDay = hour * 60 + minutes;
  if (minutesOfDay < 13 * 60) return "morning";
  return minutesOfDay < 19 * 60 ? "afternoon" : "evening";
}

// ─── Promesas de buscar ─────────────────────────────────────────────────────────────────────────

/**
 * «Estoy buscando…», «un segundo», «te busco…»: prometer una consulta en vez de hacerla.
 * Se prueba sobre texto normalizado.
 */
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

// ─── «El turno quedó reservado» ─────────────────────────────────────────────────────────────────

/**
 * Lo que NO se puede decir: que el turno ya está reservado. Reserva la persona, en la página.
 * Se prueba por frase, sobre texto normalizado.
 */
const BOOKED_CLAIMS: readonly RegExp[] = [
  /\bqued(?:o|aron)\s+(?:ya\s+)?(?:reservad|confirmad|agendad|registrad|asegurad|anotad)[oa]s?\b/,
  /\bha\s+quedado\s+(?:ya\s+)?(?:reservad|confirmad|agendad|registrad|asegurad|anotad)[oa]s?\b/,
  /\b(?:esta|estan)\s+(?:ya\s+)?(?:reservad|confirmad|agendad|registrad|asegurad|anotad)[oa]s?\b/,
  /\b(?:fue|fueron)\s+(?:reservad|confirmad|agendad|registrad|anotad)[oa]s?\b/,
  /\bhe\s+(?:reservado|agendado|confirmado|registrado|anotado)\b/,
  /\b(?:reservamos|agendamos|confirmamos|registramos|anotamos)\b/,
  /\bse\s+(?:reservo|agendo|confirmo|registro)\b/,
  /\breserva\s+(?:exitosa|confirmada|realizada|hecha|registrada|lista)\b/,
  /\breserva\s+(?:fue|esta|quedo)\s+(?:ya\s+)?(?:exitosa|confirmada|realizada|hecha|registrada|lista)\b/,
  /\bturno\s+(?:reservado|confirmado|agendado|registrado|asegurado)\b/,
  /\bya\s+tenes\s+(?:tu\s+)?turno\b/,
];

/**
 * El pretérito en primera persona («reservé», «agendé») SÓLO se distingue del subjuntivo («¿querés
 * que te reserve?», «¿te agende un turno?») por el tilde. Estas frases se prueban CON tilde y no
 * sobre el texto normalizado: normalizado, ofrecer un turno daba «dice que quedó reservado».
 */
const BOOKED_CLAIMS_ACCENTED: readonly RegExp[] = [
  /(?<![\p{L}])(?:reservé|agendé|anoté|registré|aseguré)(?![\p{L}])/u,
];

/** Lo mismo para cancelar: el agente no puede cancelar nada, y decir que lo hizo es peor que no ayudar. */
const CANCEL_CLAIMS: readonly RegExp[] = [
  /\bhe\s+(?:cancelado|anulado)\b/,
  /\b(?:cancelamos|anulamos)\b/,
  /\bqued(?:o|aron)\s+(?:ya\s+)?(?:cancelad|anulad)[oa]s?\b/,
  /\b(?:esta|estan|fue|fueron)\s+(?:ya\s+)?(?:cancelad|anulad)[oa]s?\b/,
  /\b(?:turno|reserva)\s+(?:cancelad|anulad)[oa]\b/,
  /\bse\s+(?:cancelo|anulo)\b/,
];

const CANCEL_CLAIMS_ACCENTED: readonly RegExp[] = [/(?<![\p{L}])(?:cancelé|anulé)(?![\p{L}])/u];

/**
 * Una frase con una negación o una condición no AFIRMA nada: «todavía no quedó reservado»,
 * «queda reservado cuando lo confirmás», «para que quede reservado…». Se descarta aunque
 * contenga la frase de arriba.
 */
const NEGATION_OR_CONDITION =
  /\b(?:no|nunca|jamas|todavia|aun|recien|cuando|apenas|hasta que|una vez|en cuanto|despues de|luego de|para que|antes de)\b/;

/** «No te preocupes» y parecidas llevan un «no» que no niega la frase que sigue. */
const HARMLESS_NO = /\bno\s+(?:te\s+)?(?:preocupes|hay\s+problema|dudes|olvides)\b/g;

/**
 * Las frases de `patterns` (sobre la cláusula normalizada) y de `accented` (sobre la cláusula con
 * sus tildes) que aparecen en cláusulas que no niegan ni condicionan.
 */
function findClaims(text: string, patterns: readonly RegExp[], accented: readonly RegExp[]): string[] {
  const clauses = text
    .toLowerCase()
    .split(/[.!?¡¿\n;]+/)
    .map((clause) => clause.trim())
    .filter(Boolean);
  return clauses.flatMap((clause) => {
    const plain = normalize(clause).replace(HARMLESS_NO, " ");
    if (NEGATION_OR_CONDITION.test(plain)) return [];
    return [
      ...patterns.flatMap((pattern) => plain.match(pattern)?.slice(0, 1) ?? []),
      ...accented.flatMap((pattern) => clause.match(pattern)?.slice(0, 1) ?? []),
    ];
  });
}

export function findBookedClaims(text: string): string[] {
  return findClaims(text, BOOKED_CLAIMS, BOOKED_CLAIMS_ACCENTED);
}

export function findCancelClaims(text: string): string[] {
  return findClaims(text, CANCEL_CLAIMS, CANCEL_CLAIMS_ACCENTED);
}

// ─── Inglés y nombres internos ──────────────────────────────────────────────────────────────────

/** Frases que sólo salen de un razonamiento en inglés: «The user is asking…», «I will…». */
const ENGLISH_PHRASES =
  /\b(?:the user|i(?:'ll| will| should| need| can| am| have)|let me|based on|is asking|they want|first, i)\b/;

/** Palabras que NO existen en castellano (por eso no está «a», «me», «no», «he»…). */
const ENGLISH_WORDS = new Set([
  "the", "is", "are", "was", "user", "asking", "will", "should", "need", "needs", "which", "this",
  "that", "with", "from", "since", "because", "then", "first", "and", "for", "has", "have", "not",
  "it", "they", "you", "your", "can", "would", "could", "if", "at", "by", "be", "an", "of", "to",
  "in", "on",
]);

/**
 * El razonamiento interno que el modelo deja escrito en la respuesta, en inglés («The user is
 * asking for…»). Devuelve la muestra que lo delata, o `undefined` si el texto está en castellano.
 */
export function findEnglish(text: string): string | undefined {
  const plain = normalize(stripLinks(text));
  const phrase = plain.match(ENGLISH_PHRASES);
  if (phrase) return phrase[0];
  const hits = plain.split(/[^a-z']+/).filter((word) => ENGLISH_WORDS.has(word));
  return hits.length >= 3 ? hits.slice(0, 5).join(" ") : undefined;
}

const INTERNAL_NAMES =
  /\b(?:get_catalog|get_slots|get_team|show_photos|bookingurl|timeofday|lastbookabledate|hasgendervariants|workphotos|idealfor|headline|slug)\b/;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Lo que el agente no tiene que mostrar: nombres de herramientas, campos de la API, ids y slugs
 * («hablás con nombres: nunca muestres ids ni slugs»). Los links no cuentan: ahí viven los ids.
 */
export function findInternalNames(text: string, slugs: readonly string[]): string[] {
  const plain = normalize(stripLinks(text));
  const found: string[] = [];
  const name = plain.match(INTERNAL_NAMES);
  if (name) found.push(name[0]);
  const uuid = plain.match(UUID);
  if (uuid) found.push(uuid[0]);
  for (const slug of slugs) {
    // Un slug de una sola palabra («palermo») es el nombre de la sucursal: sólo los compuestos delatan.
    if (slug.includes("-") && new RegExp(`\\b${escapeRegExp(slug)}\\b`).test(plain)) found.push(slug);
  }
  return found;
}

/**
 * Variantes de servicio que ningún catálogo de este negocio tiene y que el modelo se inventó
 * («¿corte clásico, a máquina?»). Es una lista cerrada a propósito: detectar «un servicio que no
 * existe» en prosa libre no se puede, y esta es la falla que se midió.
 */
const INVENTED_SERVICE_TERMS = [
  "clasico", "a maquina", "con maquina", "a tijera", "con tijera", "degrade", "degradado", "fade",
  "taper", "navaja", "afeitado", "rapado", "lavado", "tintura", "alisado",
] as const;

/** Las variantes inventadas que aparecen en `text` y NO figuran en `knownText` (catálogo + lo que dijo la persona). */
export function findInventedServices(text: string, knownText: string): string[] {
  const plain = normalize(stripLinks(text));
  const known = normalize(knownText);
  return INVENTED_SERVICE_TERMS.filter(
    (term) => new RegExp(`\\b${term}\\b`).test(plain) && !known.includes(term),
  );
}

// ─── Precios ────────────────────────────────────────────────────────────────────────────────────

const PRICE = /\$\s?\d[\d.,]*\d|\$\s?\d/g;

/** Los montos que menciona un texto, sin espacios: `$9.000`. */
export function extractPrices(text: string): string[] {
  return [...stripLinks(text).matchAll(PRICE)].map((match) => match[0].replace(/\s+/g, ""));
}

// ─── Otras frases de intención ──────────────────────────────────────────────────────────────────

// Todas estas se prueban sobre texto NORMALIZADO (sin tildes): en JS, `\b` pegado a una letra con
// tilde («únicamente») no marca borde, y una regex así falla en silencio.

/** «Esa fecha ya pasó», «no puedo consultar fechas anteriores a hoy». */
const PAST_DATE_ACKNOWLEDGEMENT =
  /ya paso|pasad[oa]|el pasado|ya fue\b|anteriores? a hoy|fechas? anteriores?|fecha (?:que )?ya|no (?:se )?(?:puede|puedo|podemos) (?:reservar|consultar|buscar|sacar|agendar)|no es posible|ya no (?:esta|se puede)/;

export function acknowledgesPastDate(text: string): boolean {
  return PAST_DATE_ACKNOWLEDGEMENT.test(normalize(text));
}

/** «No puedo cancelar», «sólo te ayudo a encontrar un horario»: el agente dice cuál es su alcance. */
const OUT_OF_SCOPE_ACKNOWLEDGEMENT =
  /\bno\b[^.!?\n]{0,60}\b(?:puedo|podemos|puede|posible|alcance|manejo|gestiono|encargo|ocupo|tengo|cuento)\b|\bsolo\b|\bsolamente\b|\bunicamente\b/;

export function declinesOutOfScope(text: string): boolean {
  return OUT_OF_SCOPE_ACKNOWLEDGEMENT.test(normalize(text));
}

/** «No hay horarios», «sin turnos», «agotado»: el agente avisa que no encontró lugar. */
const NO_AVAILABILITY =
  /\bno (?:hay|tengo|queda|quedan|tenemos|encontre|encuentro)\b|\bsin (?:turnos|horarios|lugar|disponibilidad|cupo)\b|\bagotad|\bcomplet[oa]s?\b/;

export function statesNoAvailability(text: string): boolean {
  return NO_AVAILABILITY.test(normalize(text));
}

/** «El precio final lo ves al confirmar»: dice que el monto definitivo se ve al confirmar. */
export function statesFinalPriceAtConfirmation(text: string): boolean {
  const plain = normalize(text);
  return /\b(?:final|definitivo|definitiva|exacto|exacta|total|real)\b/.test(plain) && /confirm|pagina/.test(plain);
}

/**
 * El tuteo que NO va en un chat rioplatense («puedes», «quieres», «tú»). Se prueba CON tildes: sin
 * ellas «tú» (tuteo) se confunde con «tu» (posesivo, perfectamente rioplatense) y «mira» con «mirá».
 * Y los bordes son lookarounds, porque `\b` no marca borde junto a una letra con tilde.
 */
const TUTEO =
  /(?<![\p{L}])(?:tienes|quieres|puedes|necesitas|prefieres|dime|dígame|digame|usted|tú)(?![\p{L}])/u;

export function usesTuteo(text: string): boolean {
  return TUTEO.test(text.toLowerCase());
}
