/**
 * 💬 Una conversación con el agente, reducida a lo que las aserciones necesitan.
 *
 * Las propiedades de la suite son funciones PURAS sobre este modelo (`properties.ts`): no tocan
 * `t`, ni la red, ni el reloj. Eso permite calibrarlas con conversaciones armadas a mano
 * (`calibration.eval.ts`) y probar que cada falla medida pone rojo lo que tiene que poner rojo.
 */
import type { EveEvalContext, EveEvalSession, EveEvalTurn } from "eve/evals";
import { mayCorrect, type CorrectingHook } from "../../agent/lib/corrections.js";
import { isGallery } from "../../agent/lib/gallery.js";
import { bookingUrlsIn } from "../../agent/lib/links.js";
import { isUnanswered, looksLikeToolCall } from "../../agent/lib/replies.js";
import { inventedData } from "../../agent/lib/invented.js";
import { namesIn } from "../../agent/lib/names.js";
import { slotsCountOf } from "../../agent/lib/slots-memory.js";
import { acquireModelBudget, modelRequestsIn, settleModelBudget } from "./rate-gate.js";

export interface ToolCallRecord {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
  /** `undefined` si la herramienta no devolvió o el valor no vino inline. */
  readonly output: unknown;
  /** `completed`, `failed`, `pending`… tal como lo reporta eve. */
  readonly status: string;
}

export interface AssistantText {
  /** `reply` es la respuesta del turno; `narration` es lo que escribió de camino a otra herramienta. */
  readonly phase: string;
  readonly text: string;
}

export interface TurnRecord {
  readonly user: string;
  /** Todo lo que el agente escribió en el turno, en orden: narración y respuesta. */
  readonly texts: readonly AssistantText[];
  /** Las herramientas que llamó EN ESTE turno, en orden. */
  readonly toolCalls: readonly ToolCallRecord[];
  /**
   * Los hooks del agente que corrigieron el turno con un turno extra, como los anotó eve
   * (`source.hook`). Lo que el agente escribió y llamó en esos turnos extra YA está sumado a `texts`
   * y `toolCalls`: para la persona fue la respuesta a su mismo mensaje, unos segundos más tarde.
   */
  readonly correctedBy?: readonly string[];
}

export type { CorrectingHook };

export interface Conversation {
  readonly turns: readonly TurnRecord[];
  /** Si un envío tiró (transporte, timeout), la conversación quedó incompleta y esto dice por qué. */
  readonly failure?: string;
}

export interface PositionedCall extends ToolCallRecord {
  /** Índice (desde 0) del turno en el que se llamó. */
  readonly turn: number;
}

// ─── Armado desde eve ───────────────────────────────────────────────────────────────────────────

function textsOf(turn: EveEvalTurn): AssistantText[] {
  const texts: AssistantText[] = [];
  for (const event of turn.events) {
    if (event.type !== "content.completed") continue;
    const { kind, phase, value } = event.data;
    if (kind === "text" && typeof value === "string") texts.push({ phase, text: value });
  }
  // La respuesta final cuenta siempre, aunque su texto no haya llegado inline en los eventos.
  if (turn.reply && !texts.some((part) => part.phase === "reply")) {
    texts.push({ phase: "reply", text: turn.reply });
  }
  return texts;
}

function toTurnRecord(user: string, turn: EveEvalTurn): TurnRecord {
  return {
    user,
    texts: textsOf(turn),
    toolCalls: turn.toolCalls.map((call) => ({
      name: call.name,
      input: call.input,
      output: call.output,
      status: call.status,
    })),
  };
}

/** Por qué falló un turno, o `undefined` si salió bien. Un turno fallido NO es una respuesta del agente. */
function turnFailure(turn: EveEvalTurn): string | undefined {
  if (turn.status === "completed" && turn.error === undefined) return undefined;
  return turn.error ? `${turn.error.code}: ${turn.error.message}` : `el turno terminó en estado «${turn.status}»`;
}

interface Attempt {
  readonly turns: readonly TurnRecord[];
  readonly session: EveEvalSession | undefined;
  readonly failure: string | undefined;
}

/**
 * Qué hooks del agente van a corregir este turno, sabiendo qué links ya ofreció `get_slots`, qué
 * nombres devolvieron las herramientas y cuántos horarios trajo la última consulta.
 *
 * 🔑 Es la MISMA decisión que toman los hooks, con las mismas funciones (`inventedData`,
 *    `isUnanswered` y `looksLikeToolCall`, de `agent/lib/`). Si el eval decidiera distinto,
 *    esperaría un turno que nunca llega o mandaría el próximo mensaje encima de la corrección.
 */
export function expectedCorrections(
  turn: TurnRecord,
  offered: ReadonlySet<string>,
  knownNames: readonly string[],
  lastSlotsCount: number | null,
): CorrectingHook[] {
  const hooks: CorrectingHook[] = [];
  const replyTexts = replyTextsOf(turn);
  // Un solo hook de datos inventados por turno, y cuál lo decide `inventedData`: la misma decisión del agente.
  const invented = inventedData({
    texts: turn.texts.map((part) => part.text),
    replyTexts,
    calledTools: turn.toolCalls.map((call) => call.name),
    offeredLinks: offered,
    knownNames,
    lastSlotsCount,
  });
  if (invented) hooks.push(invented.hook);
  if (isUnanswered(replyTexts)) hooks.push("empty-reply");
  if (replyTexts.some(looksLikeToolCall)) hooks.push("tool-call-text");
  return hooks;
}

/**
 * Qué hooks van a corregir AHORA: los que corrigen `latest` (el último turno que vio la persona,
 * mirado SOLO, como lo miran los hooks) y todavía pueden según `mayCorrect`, sabiendo qué hooks ya
 * corrigieron (`done`) y qué links devolvió `get_slots` en la conversación hasta acá.
 */
export function pendingCorrections(
  conversationSoFar: readonly TurnRecord[],
  latest: TurnRecord,
  done: readonly string[],
): CorrectingHook[] {
  const soFar = { turns: conversationSoFar };
  const offered = bookingUrlsOf(callsNamed(soFar, "get_slots"));
  return expectedCorrections(latest, offered, knownNamesOf(soFar), lastSlotsCountOf(soFar)).filter((hook) => mayCorrect(done, hook));
}

/** Los `name` que devolvieron las herramientas en la conversación: los que el agente anota con `rememberNames`. */
export function knownNamesOf(conversation: Conversation): string[] {
  return ["get_catalog", "get_slots", "get_team"].flatMap((name) => callsNamed(conversation, name).flatMap((call) => namesIn(call.output)));
}

/**
 * Cuántos horarios trajo el último `get_slots` completo de la conversación, como lo anota el agente
 * (`rememberSlots`); `null` si no consultó. Una llamada que falló no llega a anotarse.
 */
export function lastSlotsCountOf(conversation: Conversation): number | null {
  const last = callsNamed(conversation, "get_slots").filter((call) => call.status === "completed").at(-1);
  return last === undefined ? null : slotsCountOf(last.output);
}

/** Los hooks que arrancaron un turno, según eve: el `source.hook` de sus `delivery.admitted`. */
export function correctingHooksOf(turn: Pick<EveEvalTurn, "events">): string[] {
  return turn.events.flatMap((event) => {
    if (event.type !== "delivery.admitted") return [];
    const { source } = event.data;
    return source !== undefined && "hook" in source && source.hook !== undefined ? [source.hook] : [];
  });
}

/** Cuánto se espera el turno extra de un hook antes de darlo por perdido. */
const CORRECTION_TIMEOUT_MS = 120_000;

interface Corrected {
  readonly record: TurnRecord;
  readonly failure: string | undefined;
}

/**
 * 🔁 Si los hooks del agente van a corregir el turno, espera cada turno extra y lo suma al de la persona.
 *
 * Sin esto el próximo mensaje sale apenas termina el turno, y eve DESCARTA la corrección si otro
 * turno arranca antes («a person's input always wins»). En un chat de verdad la persona tarda en
 * escribir y la corrección llega primero: acá hay que esperarla para medir lo mismo que va a ver.
 *
 * Puede haber más de una: si el turno que arregló una respuesta vacía manda un link de afuera, lo
 * corrige el otro hook (se midió). Qué hooks corrigieron se anota como lo registró eve, y si no
 * coincide con lo que se esperaba, queda en el log.
 */
async function withCorrections(
  t: EveEvalContext,
  session: EveEvalSession,
  record: TurnRecord,
  earlier: readonly TurnRecord[],
): Promise<Corrected> {
  let merged = record;
  let latest = record;
  const done: string[] = [];
  for (;;) {
    const expected = pendingCorrections([...earlier, merged], latest, done);
    if (expected.length === 0) return { record: merged, failure: undefined };

    // El turno extra arranca solo, sin esperar presupuesto: se descuenta igual, para que las otras
    // conversaciones de la corrida no se coman el cupo del gateway.
    await acquireModelBudget(t);
    const extra = await Promise.race([session.nextTurn(), t.sleep(CORRECTION_TIMEOUT_MS).then(() => undefined)]);
    if (extra === undefined) {
      return {
        record: { ...merged, correctedBy: [...done, ...expected] },
        failure: `${expected.join(" y ")} tenía que corregir el turno y no llegó ningún turno nuevo en ${CORRECTION_TIMEOUT_MS / 1000} s`,
      };
    }
    settleModelBudget(modelRequestsIn(extra));
    const started = correctingHooksOf(extra);
    if ([...started].sort().join() !== [...expected].sort().join()) {
      t.log(`⚠️ el eval esperaba que corrigiera ${expected.join(" y ")} y el turno extra lo arrancó ${started.join(" y ") || "nadie"}`);
    }
    done.push(...(started.length > 0 ? started : expected));
    latest = toTurnRecord(record.user, extra);
    merged = {
      user: record.user,
      texts: [...merged.texts, ...latest.texts],
      toolCalls: [...merged.toolCalls, ...latest.toolCalls],
      correctedBy: [...done],
    };
    const failure = turnFailure(extra);
    if (failure) return { record: merged, failure };
  }
}

/** Manda `messages` en orden, en UNA sola sesión (la primera abre la conversación, las demás son respuestas). */
async function converseOnce(t: EveEvalContext, messages: readonly string[]): Promise<Attempt> {
  const turns: TurnRecord[] = [];
  let session: EveEvalSession | undefined;
  try {
    for (const user of messages) {
      // El gateway limita los pedidos por minuto: se reserva presupuesto ANTES de mandar el turno.
      await acquireModelBudget(t);
      const turn = session === undefined ? await t.send(user) : await session.send(user);
      session = turn.session;
      settleModelBudget(modelRequestsIn(turn));
      let record = toTurnRecord(user, turn);
      let failure = turnFailure(turn);
      if (failure === undefined) ({ record, failure } = await withCorrections(t, session, record, turns));
      turns.push(record);
      if (failure) return { turns, session, failure };
    }
  } catch (error) {
    return { turns, session, failure: error instanceof Error ? error.message : String(error) };
  }
  return { turns, session, failure: undefined };
}

/** Cuántas veces se repite una conversación entera que cayó por infraestructura antes de darla por caída. */
const MAX_INFRA_RETRIES = 2;

/**
 * Cuánto esperar antes de repetir. Si fue el límite de tasa del AI Gateway («Retry after 60s»),
 * lo que pide el gateway más un margen: repetir antes sólo gasta otro intento contra el mismo límite.
 */
function waitBeforeRetryMs(failure: string): number {
  if (!/rate limit|\b429\b/i.test(failure)) return 2_000;
  const asked = Number(failure.match(/retry after (\d+)\s*s/i)?.[1] ?? 60);
  return (asked + 5) * 1000;
}

export interface ConversationRun {
  readonly conversation: Conversation;
  /** La sesión de la conversación definitiva, para los gates de eve que se aplican a una sesión. */
  readonly session: EveEvalSession | undefined;
  /** Cuántas veces hubo que repetir TODA la conversación por una falla de infraestructura. */
  readonly infraRetries: number;
}

/**
 * Conversa con el agente y devuelve lo que pasó.
 *
 * 🚦 Un turno que FALLA (MODEL_CALL_FAILED por el límite de tasa del AI Gateway, un corte de red)
 *    no es una respuesta del agente y medirlo como tal ensucia todas las tasas. Se repite la
 *    conversación entera, en una sesión nueva, hasta `MAX_INFRA_RETRIES` veces, y la cantidad de
 *    repeticiones queda a la vista (`infra-stable`). Si tampoco así sale, la conversación queda
 *    marcada con su `failure` y se mide lo que alcanzó a pasar.
 */
export async function converse(t: EveEvalContext, messages: readonly string[]): Promise<ConversationRun> {
  for (let retries = 0; ; retries += 1) {
    const attempt = await converseOnce(t, messages);
    if (attempt.failure === undefined || retries >= MAX_INFRA_RETRIES) {
      return {
        conversation: { turns: attempt.turns, failure: attempt.failure },
        session: attempt.session,
        infraRetries: retries,
      };
    }
    const wait = waitBeforeRetryMs(attempt.failure);
    t.log(`⏳ falla de infraestructura (${attempt.failure.slice(0, 160)}): repito la conversación en ${Math.round(wait / 1000)} s (${retries + 1}/${MAX_INFRA_RETRIES})`);
    await t.sleep(wait);
  }
}

// ─── Lectura ────────────────────────────────────────────────────────────────────────────────────

/** El texto final de un turno: lo que la persona lee como respuesta. Vacío si el turno no contestó. */
export function replyOf(turn: TurnRecord): string {
  return replyTextsOf(turn).at(-1) ?? "";
}

/** Todo lo que la persona leyó como respuesta en el mensaje, en orden: la primera y las que corrigieron los hooks. */
export function replyTextsOf(turn: TurnRecord): string[] {
  return turn.texts.filter((part) => part.phase === "reply").map((part) => part.text);
}

/** Todas las llamadas a herramientas de la conversación, en el orden en que pasaron. */
export function allCalls(conversation: Conversation): PositionedCall[] {
  return conversation.turns.flatMap((turn, index) =>
    turn.toolCalls.map((call) => ({ ...call, turn: index })),
  );
}

export function callsNamed(conversation: Conversation, name: string): PositionedCall[] {
  return allCalls(conversation).filter((call) => call.name === name);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** La API devuelve `{ error, status }` como DATO cuando rechaza un pedido (400, 404…). */
export function isApiError(output: unknown): boolean {
  return typeof asRecord(output)?.error === "string";
}

/** Una llamada que terminó y cuya salida es un dato de verdad, no un error de la API. */
export function succeeded(call: ToolCallRecord): boolean {
  return call.status === "completed" && !isApiError(call.output);
}

/** Las llamadas a `name` que terminaron bien, hasta el turno `uptoTurn` inclusive. */
export function goodCalls(conversation: Conversation, name: string, uptoTurn = Infinity): PositionedCall[] {
  return callsNamed(conversation, name).filter((call) => call.turn <= uptoTurn && succeeded(call));
}

/** Recorre todo valor de texto de un JSON, con el nombre de la clave que lo contiene. */
function walk(value: unknown, visit: (key: string | undefined, leaf: string) => void, key?: string): void {
  if (typeof value === "string") {
    visit(key, value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) walk(item, visit, key);
    return;
  }
  const record = asRecord(value);
  if (record) for (const [name, item] of Object.entries(record)) walk(item, visit, name);
}

/** Todos los `bookingUrl` que devolvieron `calls`, tal cual vinieron (con la función que usa el agente). */
export function bookingUrlsOf(calls: readonly ToolCallRecord[]): Set<string> {
  return new Set(calls.flatMap((call) => bookingUrlsIn(call.output)));
}

const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** Todas las horas `HH:MM` que devolvieron `calls` (cualquier texto que sea exactamente una hora). */
export function slotTimesOf(calls: readonly ToolCallRecord[]): Set<string> {
  const times = new Set<string>();
  for (const call of calls) {
    walk(call.output, (_key, leaf) => {
      if (CLOCK.test(leaf)) times.add(leaf);
    });
  }
  return times;
}

/** La salida de `calls` como un solo texto: para buscar adentro precios o palabras del catálogo. */
export function outputsText(calls: readonly ToolCallRecord[]): string {
  return calls.map((call) => JSON.stringify(call.output ?? null)).join(" ");
}

/** Los nombres de quienes devolvió `get_team`, en todas sus sucursales y sin repetir. */
export function teamNamesOf(calls: readonly ToolCallRecord[]): string[] {
  const names = calls.flatMap((call) => {
    const branches = (call.output as { branches?: unknown } | undefined)?.branches;
    if (!Array.isArray(branches)) return [];
    return branches.flatMap((branch: { team?: unknown }) =>
      Array.isArray(branch?.team) ? branch.team.map((pro: { name?: unknown }) => pro?.name) : [],
    );
  });
  return [...new Set(names.filter((name): name is string => typeof name === "string"))];
}

/** Cuántas fotos vio la persona en las galerías que devolvió `show_photos`. */
export function photosShown(calls: readonly ToolCallRecord[]): number {
  return calls.reduce((total, call) => total + (isGallery(call.output) ? call.output.photos.length : 0), 0);
}

export interface CatalogService {
  readonly slug: string;
  readonly name: string;
  readonly priceLabel?: string;
  readonly branches: readonly string[];
}

export interface Catalog {
  readonly branches: readonly { readonly slug: string; readonly name: string }[];
  readonly services: readonly CatalogService[];
}

/** El catálogo que devolvieron las llamadas a `get_catalog`, leído sin asumir que viene completo. */
export function catalogOf(calls: readonly ToolCallRecord[]): Catalog {
  const branches: { slug: string; name: string }[] = [];
  const services: CatalogService[] = [];
  for (const call of calls) {
    const output = asRecord(call.output);
    for (const branch of Array.isArray(output?.branches) ? output.branches : []) {
      const record = asRecord(branch);
      if (typeof record?.slug === "string") branches.push({ slug: record.slug, name: String(record.name ?? record.slug) });
    }
    for (const service of Array.isArray(output?.services) ? output.services : []) {
      const record = asRecord(service);
      if (typeof record?.slug !== "string") continue;
      const label = asRecord(record.price)?.label;
      services.push({
        slug: record.slug,
        name: String(record.name ?? record.slug),
        priceLabel: typeof label === "string" ? label : undefined,
        branches: Array.isArray(record.branches) ? record.branches.map(String) : [],
      });
    }
  }
  return { branches, services };
}

// ─── Para el log del eval ───────────────────────────────────────────────────────────────────────

function summarizeOutput(call: ToolCallRecord): string {
  if (isApiError(call.output)) return `ERROR ${JSON.stringify(call.output)}`;
  if (call.name === "get_slots") {
    return `${slotTimesOf([call]).size} horarios, ${bookingUrlsOf([call]).size} links`;
  }
  if (call.name === "get_catalog") {
    const catalog = catalogOf([call]);
    return `${catalog.services.length} servicios, ${catalog.branches.length} sucursales`;
  }
  return call.status;
}

/** La conversación en líneas legibles, para `t.log` (se ve con `--verbose` y queda en los artefactos). */
export function describe(conversation: Conversation): string[] {
  const lines: string[] = [];
  for (const [index, turn] of conversation.turns.entries()) {
    lines.push(`── turno ${index + 1} · persona: ${turn.user}`);
    if (turn.correctedBy) lines.push(`   🔁 lo corrigió ${turn.correctedBy.join(" y ")}: abajo va también su turno extra`);
    for (const call of turn.toolCalls) {
      lines.push(`   🔧 ${call.name}(${JSON.stringify(call.input)}) → ${summarizeOutput(call)} [${call.status}]`);
    }
    for (const part of turn.texts) {
      lines.push(`   💬 (${part.phase}) ${part.text.replace(/\n+/g, " ⏎ ")}`);
    }
  }
  if (conversation.failure) lines.push(`   ⛔ la conversación se cortó: ${conversation.failure}`);
  return lines;
}
