/**
 * ⚙️ El entorno que necesita el agente para correr bajo `eve eval`.
 *
 * `eve eval` levanta el agente EN EL MISMO PROCESO que los evals, así que todo lo que se deja en
 * `process.env` acá lo ven las herramientas (`get_catalog`, `get_slots`) y el canal.
 */
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

/** El dev server de la API de reservas (otro repo): el negocio sale del dominio. */
const DEFAULT_API_BASE = "http://demo.lvh.me:3012";

/**
 * 🔑 NODE_ENV en `development`, y NUNCA `test`: con `test` eve reemplaza el modelo por uno de mentira.
 *
 * 📌 EL MOTIVO ORIGINAL YA NO ESTÁ. Se fijó porque `agent/channels/eve.ts` importaba `lib/auth.ts`, que
 *    valida las variables del login web y sólo acepta placeholders en desarrollo: con NODE_ENV vacío el
 *    servidor ni arrancaba. Desde el 2026-12-10 el canal ya no lo importa, y sin esto el servidor
 *    arranca (medido con la calibración). Queda porque con NODE_ENV vacío no está medido que las
 *    conversaciones usen el modelo de verdad.
 */
function useDevelopmentMode(): void {
  Reflect.set(process.env, "NODE_ENV", "development");
}

/** El secreto de la API, tomando de un archivo de entorno SÓLO esa variable (no las demás). */
function readSecretFrom(file: string): string | undefined {
  try {
    return parseEnv(readFileSync(file, "utf8")).BOOKING_AGENT_SECRET || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Antes de gastar una corrida entera: ¿responde la API y acepta el secreto? Sin esto, una API
 * caída se ve como cien aserciones en rojo con causas que parecen del agente.
 */
async function checkApiIsUp(base: string, secret: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(new URL("/api/booking-agent/catalog", base), {
      headers: { authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`No llego a la API de reservas en ${base} (${reason}). ¿Está levantado el dev server de la app?`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(`La API de reservas en ${base} rechazó BOOKING_AGENT_SECRET (HTTP ${response.status}).`);
  }
  if (!response.ok) throw new Error(`La API de reservas en ${base} respondió HTTP ${response.status} al pedir el catálogo.`);
}

/**
 * `setup` de `evals.config.ts`. Deja listo el entorno y falla RÁPIDO y claro si falta algo.
 *
 * El secreto se busca en este orden: `BOOKING_AGENT_SECRET` ya exportada (o en `.env.local`, que
 * eve carga antes de llegar acá) y, si no está, la variable de ese nombre dentro del archivo que
 * indique `BOOKING_AGENT_ENV_FILE`. Nunca se imprime.
 */
export async function prepareBookingEnvironment(): Promise<void> {
  useDevelopmentMode();
  const base = process.env.BOOKING_API_BASE || DEFAULT_API_BASE;
  process.env.BOOKING_API_BASE = base;

  if (!process.env.BOOKING_AGENT_SECRET && process.env.BOOKING_AGENT_ENV_FILE) {
    const secret = readSecretFrom(process.env.BOOKING_AGENT_ENV_FILE);
    if (secret) process.env.BOOKING_AGENT_SECRET = secret;
  }
  const secret = process.env.BOOKING_AGENT_SECRET;
  if (!secret) {
    throw new Error(
      "Falta BOOKING_AGENT_SECRET. Exportala, ponela en .env.local, o apuntá BOOKING_AGENT_ENV_FILE " +
        "al archivo de entorno de la app que la tiene.",
    );
  }

  // Contra un `--url` remoto la API la ve el servidor remoto, no esta máquina: ahí se salta.
  if (process.env.EVAL_SKIP_PREFLIGHT !== "1") await checkApiIsUp(base, secret);
}
