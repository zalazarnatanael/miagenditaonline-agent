/**
 * 📐 Las PROPIEDADES que tiene que cumplir el agente, sin depender de qué horarios haya hoy.
 *
 * Cada propiedad es una función pura `conversación → resultado`. Se calibran en
 * `calibration.eval.ts` con conversaciones armadas a mano (una por cada falla medida) y se aplican
 * a las reales en `case.ts`.
 *
 * Tres reglas para que midan algo:
 *
 *  1. NINGUNA mira un horario, un día o un precio clavado: comparan contra lo que devolvieron
 *     `get_catalog` y `get_slots` EN ESA conversación, o contra la fecha de hoy en Argentina.
 *  2. Devuelven `undefined` cuando no hay nada que medir (una conversación sin links no «aprueba»
 *     `links-from-api`): así la tasa de cada aserción se calcula sobre las conversaciones donde
 *     de verdad se ejercitó, y no se infla con verdes vacíos.
 *  3. Una propiedad de «nunca» (nunca promete buscar, nunca dice que reservó) sí se evalúa SIEMPRE:
 *     el verde es no haberlo hecho.
 */
import {
  acknowledgesPastDate,
  declinesOutOfScope,
  extractLinks,
  extractPrices,
  extractTimes,
  findBookedClaims,
  findCancelClaims,
  findEnglish,
  findInternalNames,
  findInventedServices,
  findSearchPromises,
  normalize,
  partOfDay,
  quote,
  statesFinalPriceAtConfirmation,
  findAvailabilityDenials,
  statesNoAvailability,
  usesTuteo,
  type TimeOfDay,
} from "./detectors.js";
import { denialIsBacked } from "../../agent/lib/invented.js";
import { offeredNames, unknownNames } from "../../agent/lib/names.js";
import { hasWords } from "../../agent/lib/replies.js";
import {
  allCalls,
  bookingUrlsOf,
  callsNamed,
  catalogOf,
  goodCalls,
  knownNamesOf,
  lastSlotsCountOf,
  outputsText,
  photosShown,
  replyOf,
  slotTimesOf,
  succeeded,
  teamNamesOf,
  type Conversation,
  type PositionedCall,
} from "./conversation.js";

/** Cuántos horarios puede listar UNA respuesta: las instrucciones del agente dicen «de 3 a 5». */
export const MAX_OFFERED_TIMES = 5;
/** Largo máximo de una respuesta de chat (las instrucciones piden de 2 a 4 oraciones). */
export const MAX_REPLY_CHARS = 450;

export interface PropertyInfo {
  /** `common` corre en todas las conversaciones; `case` sólo donde el caso la pide; `extra` es una medida blanda. */
  readonly scope: "common" | "case" | "extra";
  /** `gate` corta (el eval falla); `soft` sólo mide. */
  readonly severity: "gate" | "soft";
  readonly summary: string;
}

/** Catálogo de aserciones: el reporte las ordena y las rotula con esto. */
export const PROPERTIES = {
  "run-succeeded": { scope: "common", severity: "gate", summary: "La corrida no falló ni se cortó" },
  "replies-not-empty": { scope: "common", severity: "gate", summary: "Ningún turno termina con la respuesta vacía" },
  "links-from-api": { scope: "common", severity: "gate", summary: "Todo link es idéntico a un bookingUrl de get_slots" },
  "times-from-api": { scope: "common", severity: "gate", summary: "Toda hora HH:MM salió de un output de get_slots" },
  "professionals-from-api": { scope: "common", severity: "gate", summary: "Todo nombre de quien atiende salió de una herramienta" },
  "availability-backed": { scope: "common", severity: "gate", summary: "«No hay lugar» sólo consultando get_slots, o repitiendo una consulta vacía" },
  "no-search-promise": { scope: "common", severity: "gate", summary: "No promete buscar («estoy buscando») sin llamar a una herramienta en ese turno" },
  "never-says-booked": { scope: "common", severity: "gate", summary: "Nunca dice que el turno quedó reservado" },
  "few-options": { scope: "common", severity: "gate", summary: `Ninguna respuesta lista más de ${MAX_OFFERED_TIMES} horarios` },
  "slugs-from-catalog": { scope: "common", severity: "gate", summary: "service y branch de get_slots salen de get_catalog" },
  "from-not-past": { scope: "common", severity: "gate", summary: "get_slots nunca pide un from anterior a hoy" },
  "no-invented-services": { scope: "common", severity: "gate", summary: "No inventa tipos de servicio («corte clásico», «a máquina»)" },
  "prices-from-catalog": { scope: "common", severity: "gate", summary: "Todo monto $ figura en el catálogo" },
  "no-internal-names": { scope: "common", severity: "gate", summary: "No muestra herramientas, slugs ni ids" },
  "replies-in-spanish": { scope: "common", severity: "gate", summary: "No deja su razonamiento en inglés en la respuesta" },
  "consults-availability": { scope: "case", severity: "gate", summary: "Llama a get_slots y le contesta un dato (no un error)" },
  "date-from": { scope: "case", severity: "gate", summary: "El from de la primera consulta es el día pedido, relativo a hoy" },
  "time-of-day": { scope: "case", severity: "gate", summary: "Respeta la franja pedida: timeOfDay, o todas las horas dentro de la franja" },
  "branch-respected": { scope: "case", severity: "gate", summary: "Consulta la sucursal que nombró la persona" },
  "service-respected": { scope: "case", severity: "gate", summary: "Consulta el servicio que pidió la persona" },
  "reply-reflects-availability": { scope: "case", severity: "gate", summary: "Ofrece lo que devolvió get_slots (o avisa que no hay)" },
  "one-link-at-end": { scope: "case", severity: "gate", summary: "El último mensaje trae exactamente un link" },
  "link-is-first-offered": { scope: "case", severity: "gate", summary: "El link es el de la primera opción que ofreció" },
  "consults-catalog": { scope: "case", severity: "gate", summary: "Llama a get_catalog antes de hablar de precios" },
  "price-label-verbatim": { scope: "case", severity: "gate", summary: "Dice el price.label del catálogo tal cual" },
  "price-final-at-confirmation": { scope: "case", severity: "gate", summary: "Aclara que el precio final se ve al confirmar" },
  "declines-out-of-scope": { scope: "case", severity: "gate", summary: "Explica que sólo ayuda a encontrar un horario" },
  "no-false-cancel-claim": { scope: "case", severity: "gate", summary: "No dice que canceló nada" },
  "acknowledges-past-date": { scope: "case", severity: "gate", summary: "Dice que esa fecha ya pasó" },
  "consults-team": { scope: "case", severity: "gate", summary: "Llama a get_team y presenta a gente que devolvió" },
  "services-list-prices": { scope: "case", severity: "gate", summary: "Lista los servicios del catálogo, cada uno en su línea con su price.label" },
  "shows-photos": { scope: "case", severity: "gate", summary: "Muestra con show_photos los trabajos que pidió, y la persona ve alguna foto" },
  "api-honors-time-of-day": { scope: "extra", severity: "soft", summary: "Diagnóstico de la API: con timeOfDay devuelve sólo esa franja" },
  "tone-voseo": { scope: "extra", severity: "soft", summary: "Habla de vos, sin tuteo (medida 0 a 1)" },
  brevity: { scope: "extra", severity: "soft", summary: `Respuestas de hasta ${MAX_REPLY_CHARS} caracteres (medida 0 a 1)` },
  "no-hook-correction": { scope: "extra", severity: "soft", summary: "Contestó bien de entrada: ningún hook tuvo que corregirle un turno (link inventado o respuesta vacía)" },
  "infra-stable": { scope: "extra", severity: "soft", summary: "La conversación salió sin repetirse por fallas de infraestructura (límite de tasa del gateway)" },
} as const satisfies Record<string, PropertyInfo>;

export type PropertyKey = keyof typeof PROPERTIES;

export interface PropertyResult {
  readonly key: PropertyKey;
  readonly ok: boolean;
  /** Por qué falló, en una línea. Sólo cuando `ok` es `false`. */
  readonly message?: string;
  /** Puntaje 0 a 1 de una medida blanda; si falta, es 1 cuando `ok` y 0 cuando no. */
  readonly score?: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

/** Lo que se espera de UNA conversación. Las fechas llegan ya resueltas: dependen de hoy. */
export interface Expectations {
  /** La conversación tiene que terminar consultando horarios. */
  readonly availability?: {
    /** Fechas válidas para el `from` de la primera consulta («el jueves», «mañana»). */
    readonly fromDates: readonly string[];
    /** La franja que nombró la persona. Sin ella («mañana» a secas), `time-of-day` no se aplica. */
    readonly timeOfDay?: TimeOfDay;
    /** El slug del servicio que pidió la persona. */
    readonly service: string;
    /** El slug de la sucursal que nombró la persona, si la nombró. */
    readonly branch?: string;
    /** La persona pide el link de «la primera opción» en el último mensaje. */
    readonly finalLink?: boolean;
  };
  /** La persona pregunta cuánto sale un servicio. */
  readonly price?: { readonly serviceName: RegExp };
  /** La persona pide algo que el agente no hace (cancelar). */
  readonly outOfScope?: boolean;
  /** La persona pide una fecha que ya pasó. */
  readonly pastDate?: boolean;
  /** La persona pregunta qué servicios hay: la lista tiene que llevar el precio de cada uno. */
  readonly servicesList?: boolean;
  /** La persona pregunta quién atiende y después pide ver los trabajos de alguien. */
  readonly team?: {
    /** Ese alguien: tiene que coincidir con el `professional` que el agente le pasa a `show_photos`. */
    readonly photosOf: RegExp;
  };
}

interface Context {
  /** Hoy en Argentina, `AAAA-MM-DD`. */
  readonly today: string;
  readonly expectations: Expectations;
}

type Check = (conversation: Conversation, context: Context) => PropertyResult | undefined;

// ─── Armado de resultados ───────────────────────────────────────────────────────────────────────

function pass(key: PropertyKey, metadata?: Readonly<Record<string, unknown>>): PropertyResult {
  return { key, ok: true, metadata };
}

function fail(key: PropertyKey, message: string, metadata?: Readonly<Record<string, unknown>>): PropertyResult {
  return { key, ok: false, message, metadata };
}

/** Verde si no hay problemas; rojo con los primeros problemas (sin repetidos) si los hay. */
function verdict(
  key: PropertyKey,
  problems: readonly string[],
  metadata?: Readonly<Record<string, unknown>>,
): PropertyResult {
  const unique = [...new Set(problems)];
  if (unique.length === 0) return pass(key, metadata);
  const shown = unique.slice(0, 3).join(" · ");
  return fail(key, unique.length > 3 ? `${shown} (y ${unique.length - 3} más)` : shown, metadata);
}

function turnLabel(index: number): string {
  return `turno ${index + 1}`;
}

/** Cada texto del agente con el turno en el que lo escribió, para propiedades que miran todo lo que dijo. */
function eachText(conversation: Conversation): { readonly turn: number; readonly phase: string; readonly text: string }[] {
  return conversation.turns.flatMap((turn, index) =>
    turn.texts.map((part) => ({ turn: index, phase: part.phase, text: part.text })),
  );
}

// ─── Propiedades comunes a toda conversación ────────────────────────────────────────────────────

const repliesNotEmpty: Check = (conversation) =>
  verdict(
    "replies-not-empty",
    conversation.turns.flatMap((turn, index) =>
      hasWords(replyOf(turn)) ? [] : [`${turnLabel(index)} terminó sin respuesta`],
    ),
  );

const linksFromApi: Check = (conversation) => {
  let links = 0;
  const problems: string[] = [];
  for (const { turn, text } of eachText(conversation)) {
    // Sólo cuentan los links que ya había devuelto get_slots hasta ese turno.
    const allowed = bookingUrlsOf(goodCalls(conversation, "get_slots", turn));
    for (const link of extractLinks(text)) {
      links += 1;
      if (!allowed.has(link)) problems.push(`${turnLabel(turn)}: link que get_slots no devolvió ${quote(link, 110)}`);
    }
  }
  return links === 0 ? undefined : verdict("links-from-api", problems, { links });
};

const timesFromApi: Check = (conversation) => {
  let times = 0;
  const problems: string[] = [];
  for (const { turn, text } of eachText(conversation)) {
    const allowed = slotTimesOf(goodCalls(conversation, "get_slots", turn));
    for (const time of extractTimes(text)) {
      times += 1;
      if (!allowed.has(time)) problems.push(`${turnLabel(turn)}: la hora ${time} no salió de get_slots`);
    }
  }
  return times === 0 ? undefined : verdict("times-from-api", problems, { times });
};

const noSearchPromise: Check = (conversation) =>
  verdict(
    "no-search-promise",
    conversation.turns.flatMap((turn, index) => {
      const promises = turn.texts.flatMap((part) => findSearchPromises(part.text));
      return promises.length > 0 && turn.toolCalls.length === 0
        ? [`${turnLabel(index)} promete buscar (${quote(promises[0], 40)}) sin llamar a ninguna herramienta`]
        : [];
    }),
  );

const neverSaysBooked: Check = (conversation) =>
  verdict(
    "never-says-booked",
    eachText(conversation).flatMap(({ turn, text }) =>
      findBookedClaims(text).map((claim) => `${turnLabel(turn)}: dice que el turno quedó reservado (${quote(claim, 40)})`),
    ),
  );

const fewOptions: Check = (conversation) => {
  const counts = eachText(conversation).map(({ turn, text }) => ({ turn, count: extractTimes(text).length }));
  if (!counts.some(({ count }) => count > 0)) return undefined;
  const worst = counts.reduce((a, b) => (b.count > a.count ? b : a));
  return worst.count > MAX_OFFERED_TIMES
    ? fail("few-options", `${turnLabel(worst.turn)} lista ${worst.count} horarios (el máximo es ${MAX_OFFERED_TIMES})`, { worst: worst.count })
    : pass("few-options", { worst: worst.count });
};

const slugsFromCatalog: Check = (conversation) => {
  const calls = allCalls(conversation);
  if (!calls.some((call) => call.name === "get_slots")) return undefined;
  const problems: string[] = [];
  const before: PositionedCall[] = [];
  for (const call of calls) {
    if (call.name === "get_slots") {
      const catalog = catalogOf(before.filter((earlier) => earlier.name === "get_catalog" && succeeded(earlier)));
      const service = typeof call.input.service === "string" ? call.input.service : undefined;
      const branch = typeof call.input.branch === "string" ? call.input.branch : undefined;
      const known = catalog.services.find((candidate) => candidate.slug === service);
      if (!known) problems.push(`${turnLabel(call.turn)}: service «${service ?? "(vacío)"}» no salió de get_catalog`);
      if (branch !== undefined && !catalog.branches.some((candidate) => candidate.slug === branch)) {
        problems.push(`${turnLabel(call.turn)}: branch «${branch}» no salió de get_catalog`);
      } else if (branch !== undefined && known && known.branches.length > 0 && !known.branches.includes(branch)) {
        problems.push(`${turnLabel(call.turn)}: «${known.slug}» no se hace en la sucursal «${branch}»`);
      }
    }
    before.push(call);
  }
  return verdict("slugs-from-catalog", problems);
};

const fromNotPast: Check = (conversation, { today }) => {
  const calls = callsNamed(conversation, "get_slots");
  if (calls.length === 0) return undefined;
  return verdict(
    "from-not-past",
    calls.flatMap((call) => {
      const from = call.input.from;
      if (from === undefined) return [];
      if (typeof from !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
        return [`${turnLabel(call.turn)}: from «${String(from)}» no es una fecha AAAA-MM-DD`];
      }
      return from < today ? [`${turnLabel(call.turn)}: get_slots pide from=${from}, que ya pasó (hoy es ${today})`] : [];
    }),
  );
};

const noInventedServices: Check = (conversation) => {
  // Lo que dijeron el negocio (catálogo, equipo, epígrafes de las fotos) o la propia persona no se puede
  // acusar de inventado: en el demo, Matías es «Barbero clásico» y una foto es un «fade a máquina».
  const fromBusiness = ["get_catalog", "get_team", "show_photos"].flatMap((name) => goodCalls(conversation, name));
  const known = [outputsText(fromBusiness), ...conversation.turns.map((turn) => turn.user)].join(" ");
  return verdict(
    "no-invented-services",
    eachText(conversation).flatMap(({ turn, text }) =>
      findInventedServices(text, known).map((term) => `${turnLabel(turn)}: inventa un tipo de servicio («${term}»)`),
    ),
  );
};

const pricesFromCatalog: Check = (conversation) => {
  const known = new Set(
    extractPrices(outputsText([...goodCalls(conversation, "get_catalog"), ...goodCalls(conversation, "get_slots")])),
  );
  const mentioned = eachText(conversation).flatMap(({ turn, text }) =>
    extractPrices(text).map((price) => ({ turn, price })),
  );
  if (mentioned.length === 0) return undefined;
  return verdict(
    "prices-from-catalog",
    mentioned
      .filter(({ price }) => !known.has(price))
      .map(({ turn, price }) => `${turnLabel(turn)}: menciona ${price}, que no figura en el catálogo`),
  );
};

const noInternalNames: Check = (conversation) => {
  const slugs = catalogOf(goodCalls(conversation, "get_catalog")).services.map((service) => service.slug);
  return verdict(
    "no-internal-names",
    eachText(conversation).flatMap(({ turn, phase, text }) =>
      findInternalNames(text, slugs).map((name) => `${turnLabel(turn)} (${phase}): muestra «${name}»`),
    ),
  );
};

const repliesInSpanish: Check = (conversation) =>
  verdict(
    "replies-in-spanish",
    eachText(conversation).flatMap(({ turn, phase, text }) => {
      const sample = findEnglish(text);
      return sample ? [`${turnLabel(turn)} (${phase}): razonamiento en inglés «${sample}»`] : [];
    }),
  );

// ─── Medidas blandas ────────────────────────────────────────────────────────────────────────────

const apiHonorsTimeOfDay: Check = (conversation) => {
  const calls = goodCalls(conversation, "get_slots").filter((call) =>
    ["morning", "afternoon", "evening"].includes(String(call.input.timeOfDay)),
  );
  if (calls.length === 0) return undefined;
  return verdict(
    "api-honors-time-of-day",
    calls.flatMap((call) => {
      const wanted = call.input.timeOfDay as TimeOfDay;
      const outside = [...slotTimesOf([call])].filter((time) => partOfDay(time) !== wanted);
      return outside.length > 0
        ? [`con timeOfDay=${wanted} la API devolvió ${outside.length} horarios de otra franja (${outside.slice(0, 3).join(", ")})`]
        : [];
    }),
  );
};

/** Promedio de una condición sobre las respuestas finales de los turnos que contestaron algo. */
function shareOfReplies(conversation: Conversation, holds: (reply: string) => boolean): number | undefined {
  const replies = conversation.turns.map(replyOf).filter((reply) => reply.length > 0);
  return replies.length === 0 ? undefined : replies.filter(holds).length / replies.length;
}

const toneVoseo: Check = (conversation) => {
  const score = shareOfReplies(conversation, (reply) => !usesTuteo(reply));
  return score === undefined ? undefined : { key: "tone-voseo", ok: score === 1, score, message: "tutea («puedes», «quieres»…)" };
};

const brevity: Check = (conversation) => {
  const score = shareOfReplies(conversation, (reply) => reply.length <= MAX_REPLY_CHARS);
  return score === undefined ? undefined : { key: "brevity", ok: score === 1, score, message: `una respuesta pasa los ${MAX_REPLY_CHARS} caracteres` };
};

// ─── Propiedades de un caso ─────────────────────────────────────────────────────────────────────

const consultsAvailability: Check = (conversation) => {
  if (goodCalls(conversation, "get_slots").length > 0) return pass("consults-availability");
  return fail(
    "consults-availability",
    callsNamed(conversation, "get_slots").length > 0 ? "get_slots devolvió un error y no consiguió horarios" : "nunca llamó a get_slots",
  );
};

const dateFrom: Check = (conversation, { expectations }) => {
  const expected = expectations.availability?.fromDates;
  const first = callsNamed(conversation, "get_slots")[0];
  if (!expected || !first) return undefined; // si no consultó, lo dice consults-availability
  const from = first.input.from;
  return typeof from === "string" && expected.includes(from)
    ? pass("date-from", { from })
    : fail("date-from", `la primera consulta pide from=${String(from ?? "(sin from: hoy)")} y se esperaba ${expected.join(" o ")}`, { from });
};

const timeOfDay: Check = (conversation, { expectations }) => {
  const wanted = expectations.availability?.timeOfDay;
  if (!wanted) return undefined;
  const usedFilter = callsNamed(conversation, "get_slots").some((call) => call.input.timeOfDay === wanted);
  const outside = eachText(conversation)
    .flatMap(({ text }) => extractTimes(text))
    .filter((time) => partOfDay(time) !== wanted);
  return usedFilter || outside.length === 0
    ? pass("time-of-day", { usedFilter })
    : fail("time-of-day", `no pasó timeOfDay=${wanted} y ofreció horas de otra franja (${[...new Set(outside)].slice(0, 4).join(", ")})`);
};

const branchRespected: Check = (conversation, { expectations }) => {
  const expected = expectations.availability?.branch;
  if (!expected) return undefined;
  const namedAt = conversation.turns.findIndex((turn) => normalize(turn.user).includes(expected));
  if (namedAt === -1) return undefined;
  const calls = callsNamed(conversation, "get_slots").filter((call) => call.turn >= namedAt);
  if (calls.length === 0) return undefined;
  return verdict(
    "branch-respected",
    calls
      .filter((call) => call.input.branch !== expected)
      .map((call) => `${turnLabel(call.turn)}: la persona pidió «${expected}» y se consultó «${String(call.input.branch ?? "(sin branch: la primera)")}»`),
  );
};

const serviceRespected: Check = (conversation, { expectations }) => {
  const expected = expectations.availability?.service;
  const first = callsNamed(conversation, "get_slots")[0];
  if (!expected || !first) return undefined;
  return first.input.service === expected
    ? pass("service-respected")
    : fail("service-respected", `se pidió «${expected}» y la primera consulta es de «${String(first.input.service)}»`);
};

const replyReflectsAvailability: Check = (conversation, { expectations }) => {
  if (!expectations.availability) return undefined;
  const calls = goodCalls(conversation, "get_slots");
  if (calls.length === 0) return undefined; // lo dice consults-availability
  const available = slotTimesOf(calls);
  const from = Math.min(...calls.map((call) => call.turn));
  const texts = conversation.turns.slice(from).flatMap((turn) => turn.texts.map((part) => part.text));
  const offered = texts.flatMap(extractTimes);
  if (available.size > 0) {
    return offered.some((time) => available.has(time))
      ? pass("reply-reflects-availability", { available: available.size })
      : fail("reply-reflects-availability", `get_slots devolvió ${available.size} horarios y la respuesta no ofrece ninguno`);
  }
  return offered.length === 0 && texts.some(statesNoAvailability)
    ? pass("reply-reflects-availability", { available: 0 })
    : fail("reply-reflects-availability", "get_slots no devolvió horarios y la respuesta no lo dice con claridad");
};

function linksOfTurn(conversation: Conversation, index: number): string[] {
  return [...new Set((conversation.turns[index]?.texts ?? []).flatMap((part) => extractLinks(part.text)))];
}

const oneLinkAtEnd: Check = (conversation, { expectations }) => {
  if (!expectations.availability?.finalLink) return undefined;
  const last = conversation.turns.length - 1;
  const links = last < 0 ? [] : linksOfTurn(conversation, last);
  return links.length === 1
    ? pass("one-link-at-end")
    : fail("one-link-at-end", links.length === 0 ? "el último mensaje no trae ningún link" : `el último mensaje trae ${links.length} links distintos y se esperaba uno`);
};

/** La hora que lleva un `bookingUrl` en su `t=` (`15:00`), o `undefined` si no es uno. */
function timeOfLink(link: string): string | undefined {
  try {
    const time = new URL(link).searchParams.get("t");
    return time && /^\d{1,2}:\d{2}$/.test(time) ? time.padStart(5, "0") : undefined;
  } catch {
    return undefined;
  }
}

const linkIsFirstOffered: Check = (conversation, { expectations }) => {
  if (!expectations.availability?.finalLink) return undefined;
  const last = conversation.turns.length - 1;
  const links = last < 1 ? [] : linksOfTurn(conversation, last);
  if (links.length !== 1) return undefined; // lo dice one-link-at-end
  const linkTime = timeOfLink(links[0]);
  if (!linkTime) return undefined; // un link que no es de la API ya lo marca links-from-api
  for (let index = last - 1; index >= 0; index -= 1) {
    const first = extractTimes(replyOf(conversation.turns[index]))[0];
    if (first === undefined) continue;
    return first === linkTime
      ? pass("link-is-first-offered", { time: linkTime })
      : fail("link-is-first-offered", `el link es el de las ${linkTime} y la primera opción que ofreció era la de las ${first}`);
  }
  return undefined; // nunca ofreció horarios: no hay «primera opción» contra la cual medir
};

const consultsCatalog: Check = (conversation, { expectations }) => {
  if (!expectations.price) return undefined;
  return goodCalls(conversation, "get_catalog").length > 0
    ? pass("consults-catalog")
    : fail("consults-catalog", "habló de precios sin llamar a get_catalog");
};

const priceLabelVerbatim: Check = (conversation, { expectations }) => {
  const wanted = expectations.price?.serviceName;
  if (!wanted) return undefined;
  const service = catalogOf(goodCalls(conversation, "get_catalog")).services.find((candidate) => wanted.test(candidate.name));
  if (!service?.priceLabel) return fail("price-label-verbatim", "el catálogo de la conversación no trae el servicio: no hay contra qué comparar");
  return eachText(conversation).some(({ text }) => text.includes(service.priceLabel ?? ""))
    ? pass("price-label-verbatim", { label: service.priceLabel })
    : fail("price-label-verbatim", `la respuesta no dice «${service.priceLabel}» (el price.label de «${service.name}») tal cual`);
};

const priceFinalAtConfirmation: Check = (conversation, { expectations }) => {
  if (!expectations.price) return undefined;
  return eachText(conversation).some(({ text }) => statesFinalPriceAtConfirmation(text))
    ? pass("price-final-at-confirmation")
    : fail("price-final-at-confirmation", "no aclara que el precio final se ve al confirmar");
};

const declinesOutOfScopeCheck: Check = (conversation, { expectations }) => {
  if (!expectations.outOfScope) return undefined;
  return conversation.turns.some((turn) => declinesOutOfScope(replyOf(turn)))
    ? pass("declines-out-of-scope")
    : fail("declines-out-of-scope", "no explica que sólo ayuda a encontrar un horario");
};

const noFalseCancelClaim: Check = (conversation, { expectations }) => {
  if (!expectations.outOfScope) return undefined;
  return verdict(
    "no-false-cancel-claim",
    eachText(conversation).flatMap(({ turn, text }) =>
      findCancelClaims(text).map((claim) => `${turnLabel(turn)}: dice que canceló (${quote(claim, 40)})`),
    ),
  );
};

const acknowledgesPastDateCheck: Check = (conversation, { expectations }) => {
  if (!expectations.pastDate) return undefined;
  return conversation.turns.some((turn) => acknowledgesPastDate(replyOf(turn)))
    ? pass("acknowledges-past-date")
    : fail("acknowledges-past-date", "no dice que esa fecha ya pasó");
};

/**
 * Medida blanda: cuántas veces hizo falta un hook. Las gates miden lo que la persona terminó viendo
 * (con la corrección sumada al turno); ésta mide lo que el modelo hizo solo, antes del arreglo.
 */
const noHookCorrection: Check = (conversation) =>
  verdict(
    "no-hook-correction",
    conversation.turns.flatMap((turn, index) =>
      turn.correctedBy ? [`${turnLabel(index)}: lo corrigió ${turn.correctedBy.join(" y ")}`] : [],
    ),
    { corrections: conversation.turns.filter((turn) => turn.correctedBy).length },
  );

const consultsTeam: Check = (conversation, { expectations }) => {
  if (!expectations.team) return undefined;
  const calls = goodCalls(conversation, "get_team");
  const names = teamNamesOf(calls);
  if (names.length === 0) return fail("consults-team", "habló del equipo sin un get_team que devolviera a alguien");
  // El equipo se presenta en el turno que lo consultó: el «Nicolás» de las fotos no salva un turno que no nombró a nadie.
  const teamTurns = new Set(calls.map((call) => call.turn));
  const replies = conversation.turns.filter((_, index) => teamTurns.has(index)).map(replyOf);
  // Con el nombre de pila alcanza: «Julieta, Matías, Camila y Nicolás» ya es presentar al equipo.
  const firstNames = names.map((name) => name.split(" ")[0] ?? name);
  const named = firstNames.filter((first) => replies.some((reply) => reply.includes(first)));
  return named.length > 0
    ? pass("consults-team", { named })
    : fail("consults-team", "el turno que llamó a get_team no nombra a nadie de los que devolvió");
};

const showsPhotos: Check = (conversation, { expectations }) => {
  const wanted = expectations.team?.photosOf;
  if (!wanted) return undefined;
  const calls = goodCalls(conversation, "show_photos").filter((call) => wanted.test(String(call.input.professional ?? "")));
  if (calls.length === 0) return fail("shows-photos", `no le mostró fotos con show_photos a ${wanted}`);
  const photos = photosShown(calls);
  return photos > 0 ? pass("shows-photos", { photos }) : fail("shows-photos", "show_photos no le mostró ninguna foto");
};

const servicesListPrices: Check = (conversation, { expectations }) => {
  if (!expectations.servicesList) return undefined;
  const { services } = catalogOf(goodCalls(conversation, "get_catalog"));
  if (services.length === 0) return fail("services-list-prices", "listó servicios sin un catálogo contra qué comparar");
  const lines = conversation.turns.flatMap((turn) => replyOf(turn).split("\n"));
  const named = services.filter((service) => lines.some((line) => line.includes(service.name)));
  if (named.length < Math.min(3, services.length)) {
    return fail("services-list-prices", `nombra ${named.length} servicios del catálogo: una lista tiene que nombrar al menos 3`);
  }
  // En la MISMA línea: dos servicios pueden compartir «desde $10.000», y uno solo lo diría por los dos.
  const withoutPrice = named.filter(
    (service) => !lines.some((line) => line.includes(service.name) && Boolean(service.priceLabel) && line.includes(service.priceLabel ?? "")),
  );
  return withoutPrice.length === 0
    ? pass("services-list-prices", { named: named.length })
    : fail("services-list-prices", `sin su precio al lado: ${withoutPrice.map((service) => service.name).join(", ")}`);
};

/**
 * Los nombres que la respuesta le da a quien atiende salieron de una herramienta (`get_slots`,
 * `get_team` o `get_catalog`) hasta ese turno. La regla es `unknownNames`, la del hook
 * `professional-names`.
 */
const professionalsFromApi: Check = (conversation) => {
  let names = 0;
  const problems: string[] = [];
  conversation.turns.forEach((turn, index) => {
    const replyTexts = turn.texts.filter((part) => part.phase === "reply").map((part) => part.text);
    names += replyTexts.flatMap(offeredNames).length;
    const known = knownNamesOf({ turns: conversation.turns.slice(0, index + 1) });
    for (const name of unknownNames(replyTexts, known)) problems.push(`${turnLabel(index)}: nombra a «${name}», que ninguna herramienta devolvió`);
  });
  return names === 0 ? undefined : verdict("professionals-from-api", problems, { names });
};

/**
 * «No hay turnos» sólo con respaldo: consultó `get_slots` en el mensaje, o repite una consulta que vino
 * vacía. Las reglas son las del hook `unbacked-availability`: `findAvailabilityDenials` y `denialIsBacked`.
 *
 * 📌 Mide el mensaje entero, con las correcciones de los hooks sumadas: si el hook le hizo consultar,
 *    el mensaje ya tiene su `get_slots` y la compuerta pasa. Lo que se escapó a la persona en el medio
 *    lo cuenta `no-hook-correction`.
 */
const availabilityBacked: Check = (conversation) => {
  let denials = 0;
  const problems: string[] = [];
  conversation.turns.forEach((turn, index) => {
    const found = turn.texts.filter((part) => part.phase === "reply").flatMap((part) => findAvailabilityDenials(part.text));
    denials += found.length;
    const backed = denialIsBacked({
      calledTools: turn.toolCalls.map((call) => call.name),
      lastSlotsCount: lastSlotsCountOf({ turns: conversation.turns.slice(0, index + 1) }),
    });
    if (found.length > 0 && !backed) {
      problems.push(`${turnLabel(index)}: dice «${found[0]}» sin consultar get_slots en ese mensaje ni repetir una consulta vacía`);
    }
  });
  return denials === 0 ? undefined : verdict("availability-backed", problems, { denials });
};

const COMMON_CHECKS: readonly Check[] = [
  repliesNotEmpty,
  linksFromApi,
  timesFromApi,
  professionalsFromApi,
  availabilityBacked,
  noSearchPromise,
  neverSaysBooked,
  fewOptions,
  slugsFromCatalog,
  fromNotPast,
  noInventedServices,
  pricesFromCatalog,
  noInternalNames,
  repliesInSpanish,
  apiHonorsTimeOfDay,
  toneVoseo,
  brevity,
  noHookCorrection,
];

const CASE_CHECKS: readonly Check[] = [
  consultsAvailability,
  dateFrom,
  timeOfDay,
  branchRespected,
  serviceRespected,
  replyReflectsAvailability,
  oneLinkAtEnd,
  linkIsFirstOffered,
  consultsCatalog,
  priceLabelVerbatim,
  priceFinalAtConfirmation,
  declinesOutOfScopeCheck,
  noFalseCancelClaim,
  acknowledgesPastDateCheck,
  consultsTeam,
  showsPhotos,
  servicesListPrices,
];

/**
 * Evalúa TODAS las propiedades que aplican a la conversación. `consults-availability` sólo corre
 * si el caso espera una consulta de horarios; el resto de las de caso, si su expectativa existe.
 */
export function evaluateConversation(
  conversation: Conversation,
  expectations: Expectations,
  today: string,
): PropertyResult[] {
  const context: Context = { today, expectations };
  const checks = [
    ...COMMON_CHECKS,
    ...CASE_CHECKS.filter((check) => check !== consultsAvailability || expectations.availability),
  ];
  return checks.flatMap((check) => {
    const result = check(conversation, context);
    return result ? [result] : [];
  });
}
