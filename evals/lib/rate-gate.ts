/**
 * 🚦 Un presupuesto de pedidos al modelo, compartido por TODAS las conversaciones de la corrida.
 *
 * El AI Gateway limita a `google/gemini-2.5-flash-lite` («limit of 5 requests per minute», medido
 * en este plan). En una corrida de 24 conversaciones sin freno propio: tolera una ráfaga de ~10
 * pedidos y después frena ~1 minuto por vez; 8 de 24 conversaciones cayeron con MODEL_CALL_FAILED y
 * hubo que repetirlas, que gasta MÁS pedidos contra el mismo límite y alarga todo.
 *
 * Es una cubeta de fichas: cada turno reserva `TURN_COST` fichas antes de mandarse y, al terminar,
 * devuelve las que no usó (un turno que contesta de una gasta 1 pedido; uno que llama a una
 * herramienta, 2). Sostiene `EVAL_MODEL_RPM` pedidos por minuto (5 por defecto; `0` apaga el freno,
 * para un plan con más cupo).
 *
 * 📌 El estado vive en `globalThis`: eve puede cargar cada `.eval.ts` por separado, y un estado de
 *    módulo no se compartiría entre ellos; el presupuesto TIENE que ser uno solo por proceso.
 */
import type { EveEvalContext, EveEvalTurn } from "eve/evals";

/** Pedidos por minuto que se sostienen sin que el gateway frene. */
const DEFAULT_REQUESTS_PER_MINUTE = 5;
/** Ráfaga inicial. El gateway tolera ~10; se deja margen porque otros usan el mismo cupo. */
const BURST = 8;
/** Pedidos al modelo que se supone que gasta un turno (herramienta + respuesta + un reintento). */
const TURN_COST = 3;

const EPSILON = 1e-9;

/** Una cubeta de fichas con reloj inyectado, para poder calibrarla sin esperar. */
export class TokenBucket {
  readonly #capacity: number;
  readonly #perMinute: number;
  #tokens: number;
  #updatedAt: number;

  constructor(capacity: number, perMinute: number, now: number) {
    this.#capacity = capacity;
    this.#perMinute = perMinute;
    this.#tokens = capacity;
    this.#updatedAt = now;
  }

  #refill(now: number): void {
    if (now <= this.#updatedAt) return;
    this.#tokens = Math.min(this.#capacity, this.#tokens + ((now - this.#updatedAt) / 60_000) * this.#perMinute);
    this.#updatedAt = now;
  }

  /** Milisegundos hasta tener `cost` fichas (0 si ya las hay). */
  waitMs(cost: number, now: number): number {
    this.#refill(now);
    const missing = Math.min(cost, this.#capacity) - this.#tokens;
    // La tolerancia absorbe el error de redondeo de la reposición fraccionaria (2.9999999999999996 ≈ 3).
    return missing <= EPSILON ? 0 : Math.ceil((missing / this.#perMinute) * 60_000 - 1e-6);
  }

  /** Saca `cost` fichas si las hay; si no, no toca nada y devuelve `false`. */
  take(cost: number, now: number): boolean {
    this.#refill(now);
    const needed = Math.min(cost, this.#capacity);
    if (this.#tokens + EPSILON < needed) return false;
    this.#tokens = Math.max(0, this.#tokens - needed);
    return true;
  }

  /** Devuelve fichas (nunca pasa de la capacidad). */
  give(amount: number, now: number): void {
    this.#refill(now);
    this.#tokens = Math.min(this.#capacity, this.#tokens + amount);
  }
}

const STORE_KEY = Symbol.for("miagenditaonline.evals.model-request-bucket");

/** La cubeta única del proceso, o `undefined` si el freno está apagado. */
function sharedBucket(): TokenBucket | undefined {
  const perMinute = Number(process.env.EVAL_MODEL_RPM ?? DEFAULT_REQUESTS_PER_MINUTE);
  if (!(perMinute > 0)) return undefined;
  const store = globalThis as unknown as Record<symbol, TokenBucket | undefined>;
  store[STORE_KEY] ??= new TokenBucket(BURST, perMinute, Date.now());
  return store[STORE_KEY];
}

/** Espera hasta que haya presupuesto para un turno y lo reserva. Va ANTES de mandar cada mensaje. */
export async function acquireModelBudget(t: EveEvalContext): Promise<void> {
  const bucket = sharedBucket();
  if (!bucket) return;
  for (;;) {
    if (bucket.take(TURN_COST, Date.now())) return;
    await t.sleep(Math.min(Math.max(bucket.waitMs(TURN_COST, Date.now()), 250), 5_000));
  }
}

/** Cuántos pedidos al modelo hizo un turno: cada `model.started` es uno. */
export function modelRequestsIn(turn: EveEvalTurn): number {
  return turn.events.filter((event) => event.type === "model.started").length;
}

/** Devuelve lo que el turno reservó de más. Va DESPUÉS de cada turno que terminó. */
export function settleModelBudget(requests: number): void {
  sharedBucket()?.give(Math.max(0, TURN_COST - requests), Date.now());
}
