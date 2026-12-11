/**
 * 📊 El resumen de la suite: tasa de aprobación POR ASERCIÓN y POR CASO, y el costo total.
 *
 * `eve eval` imprime un renglón por conversación y, con `--repeat`, «3/4 passed» por caso. No dice
 * cuánto aprueba cada aserción ni cuánto costó la corrida, que son los dos números que hacen falta
 * para comparar una versión del agente contra otra. Este reporter los suma al final del reporte de
 * eve (los reporters de la config corren después del de consola) y los deja también en
 * `.eve/evals/<corrida>/suite-summary.json` para poder compararlos con una corrida anterior.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import type { EveEval, EveEvalResult, EveEvalRunSummary } from "eve/evals";
import type { EvalReporter } from "eve/evals/reporters";
import { PROPERTIES } from "./properties.js";

/** Las conversaciones llevan este tag; la calibración de los detectores, no. */
const CONVERSATION_TAG = "conversation";

interface AssertionTally {
  readonly key: string;
  readonly severity: "gate" | "soft";
  /** En cuántas conversaciones se ejercitó. */
  applicable: number;
  /** En cuántas dio 1 (cumplida del todo). */
  passed: number;
  scoreSum: number;
  /** Aserciones que tiraron (p. ej. un juez sin crédito): no cuentan como falla del agente. */
  errored: number;
  readonly failures: string[];
}

interface CaseTally {
  readonly id: string;
  attempts: number;
  passed: number;
  failed: number;
  errored: number;
  readonly failedKeys: Map<string, number>;
}

export interface SuiteReport {
  readonly startedAt: string;
  readonly completedAt: string;
  /** Qué agente se midió: dos corridas con la misma huella midieron el mismo `agent/`. */
  readonly agent: { readonly fingerprint: string; readonly files: number };
  readonly conversations: number;
  readonly conversationsPassed: number;
  readonly conversationsFailed: number;
  readonly executionErrors: number;
  readonly cost: {
    readonly totalUsd: number;
    readonly perConversationUsd: number;
    readonly conversationsWithoutCost: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cachedTokens: number;
    readonly modelRequests: number;
  };
  readonly assertions: readonly (Omit<AssertionTally, "failures"> & { readonly rate: number; readonly examples: readonly string[] })[];
  readonly cases: readonly (Omit<CaseTally, "failedKeys"> & { readonly failedKeys: Readonly<Record<string, number>> })[];
  /** Una fila por conversación, para comparar dos corridas conversación a conversación. */
  readonly runs: readonly {
    readonly id: string;
    readonly attempt?: number;
    readonly verdict: string;
    readonly failedKeys: readonly string[];
    readonly costUsd?: number;
    readonly modelRequests: number;
  }[];
  readonly calibration: { readonly passed: number; readonly total: number };
}

function labelOf(result: EveEvalResult): string {
  return result.attempt === undefined ? result.id : `${result.id}#${result.attempt}`;
}

/** El orden del catálogo de propiedades manda; lo que no está (los jueces) va al final. */
function orderOf(key: string): number {
  const index = Object.keys(PROPERTIES).indexOf(key);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

/**
 * Una huella del contenido de `agent/` (instrucciones, herramientas, canal, modelo). Sin ella, una
 * tasa que sube o baja entre dos corridas no dice si cambió el agente o fue el azar del modelo.
 */
async function fingerprintAgent(root: string): Promise<SuiteReport["agent"]> {
  const files: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await walk(path);
      else files.push(path);
    }
  };
  try {
    await walk(root);
  } catch {
    return { fingerprint: "sin-agent", files: 0 };
  }
  const hash = createHash("sha256");
  for (const file of files.sort()) {
    hash.update(`${relative(root, file)}\0`);
    hash.update(await readFile(file));
    hash.update("\0");
  }
  return { fingerprint: hash.digest("hex").slice(0, 10), files: files.length };
}

interface Spend {
  readonly costUsd: number | undefined;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedTokens: number;
  /** Pedidos al modelo (cada `model.started`): lo que cuenta contra el límite del gateway. */
  readonly modelRequests: number;
}

/**
 * Lo que gastó una conversación, sumando `usage.recorded` de TODAS sus sesiones, también la que se
 * descartó por una falla de infraestructura: lo que el proveedor cobró, cobrado está. No se usa
 * `derived.usage`, que pierde el costo ENTERO si una sola sesión no lo reportó (un turno que cayó
 * por el límite de tasa), y entonces la corrida parece más barata de lo que fue.
 */
function spendOf(result: EveEvalResult): Spend {
  // Una sesión puede venir capturada más de una vez: se toma la captura más completa de cada una.
  const bySession = new Map<string, NonNullable<EveEvalResult["result"]["sessions"]>[number]["events"]>();
  for (const [index, session] of (result.result.sessions ?? []).entries()) {
    const key = session.sessionId ?? `sin-id-${index}`;
    if ((bySession.get(key)?.length ?? -1) < session.events.length) bySession.set(key, session.events);
  }
  let costUsd: number | undefined;
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedTokens = 0;
  let modelRequests = 0;
  for (const events of bySession.values()) {
    for (const event of events) {
      if (event.type === "model.started") modelRequests += 1;
      if (event.type !== "usage.recorded") continue;
      const { usage } = event.data;
      inputTokens += usage.inputTokens;
      outputTokens += usage.outputTokens;
      cachedTokens += usage.cacheReadTokens;
      if (usage.costUsd !== undefined) costUsd = (costUsd ?? 0) + usage.costUsd;
    }
  }
  return { costUsd, inputTokens, outputTokens, cachedTokens, modelRequests };
}

export function buildReport(
  results: readonly EveEvalResult[],
  tagsById: ReadonlyMap<string, readonly string[]>,
  window: { readonly startedAt: string; readonly completedAt: string },
  agent: SuiteReport["agent"],
): SuiteReport {
  const isConversation = (result: EveEvalResult) => tagsById.get(result.id)?.includes(CONVERSATION_TAG) === true;
  const conversations = results.filter(isConversation);
  const calibration = results.filter((result) => !isConversation(result));

  const tallies = new Map<string, AssertionTally>();
  const cases = new Map<string, CaseTally>();
  let totalUsd = 0;
  let withoutCost = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedTokens = 0;
  let modelRequests = 0;
  const runs: SuiteReport["runs"][number][] = [];

  for (const result of conversations) {
    const failedHere: string[] = [];
    const tally = cases.get(result.id) ?? { id: result.id, attempts: 0, passed: 0, failed: 0, errored: 0, failedKeys: new Map() };
    cases.set(result.id, tally);
    tally.attempts += 1;
    if (result.error !== undefined) tally.errored += 1;
    if (result.verdict === "failed") tally.failed += 1;
    else tally.passed += 1;

    for (const assertion of result.assertions) {
      if (assertion.key === undefined) continue;
      const entry =
        tallies.get(assertion.key) ??
        { key: assertion.key, severity: assertion.severity, applicable: 0, passed: 0, scoreSum: 0, errored: 0, failures: [] };
      tallies.set(assertion.key, entry);
      if (assertion.errored || assertion.score === undefined) {
        entry.errored += 1;
        continue;
      }
      entry.applicable += 1;
      entry.scoreSum += assertion.score;
      if (assertion.score >= 1) {
        entry.passed += 1;
      } else {
        entry.failures.push(`${labelOf(result)} — ${assertion.message ?? "sin detalle"}`);
        if (assertion.severity === "gate") {
          failedHere.push(assertion.key);
          tally.failedKeys.set(assertion.key, (tally.failedKeys.get(assertion.key) ?? 0) + 1);
        }
      }
    }

    const spend = spendOf(result);
    runs.push({ id: result.id, attempt: result.attempt, verdict: result.verdict, failedKeys: failedHere, costUsd: spend.costUsd, modelRequests: spend.modelRequests });
    if (spend.costUsd === undefined) withoutCost += 1;
    else totalUsd += spend.costUsd;
    inputTokens += spend.inputTokens;
    outputTokens += spend.outputTokens;
    cachedTokens += spend.cachedTokens;
    modelRequests += spend.modelRequests;
  }

  return {
    // Sólo las dos horas: `onRunComplete` entrega el resumen entero de eve (con todos los eventos).
    startedAt: window.startedAt,
    completedAt: window.completedAt,
    agent,
    conversations: conversations.length,
    conversationsPassed: conversations.filter((result) => result.verdict !== "failed").length,
    conversationsFailed: conversations.filter((result) => result.verdict === "failed").length,
    executionErrors: conversations.filter((result) => result.error !== undefined).length,
    cost: {
      totalUsd,
      perConversationUsd: conversations.length === 0 ? 0 : totalUsd / conversations.length,
      conversationsWithoutCost: withoutCost,
      inputTokens,
      outputTokens,
      cachedTokens,
      modelRequests,
    },
    assertions: [...tallies.values()]
      .sort((a, b) => orderOf(a.key) - orderOf(b.key) || a.key.localeCompare(b.key))
      .map(({ failures, ...entry }) => ({
        ...entry,
        rate: entry.applicable === 0 ? 0 : entry.scoreSum / entry.applicable,
        examples: failures.slice(0, 2),
      })),
    cases: [...cases.values()]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(({ failedKeys, ...entry }) => ({ ...entry, failedKeys: Object.fromEntries(failedKeys) })),
    runs,
    calibration: {
      passed: calibration.filter((result) => result.verdict === "passed").length,
      total: calibration.length,
    },
  };
}

// ─── Texto ──────────────────────────────────────────────────────────────────────────────────────

/** Los títulos con los que el reporte agrupa las aserciones. */
const SCOPE_TITLES: Readonly<Record<string, string>> = {
  common: "comunes a toda conversación",
  case: "propias de cada caso",
  extra: "extras (blandas: miden, no cortan)",
};

function percent(rate: number): string {
  return `${Math.round(rate * 100)}%`.padStart(4);
}

function usd(amount: number): string {
  return `US$ ${amount.toFixed(4)}`;
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function renderReport(report: SuiteReport): string[] {
  const lines: string[] = [];
  const seconds = Math.round((Date.parse(report.completedAt) - Date.parse(report.startedAt)) / 1000);

  lines.push("", "══════════════ RESUMEN DE LA SUITE ══════════════");
  if (report.calibration.total > 0) {
    lines.push(`Calibración de los detectores: ${report.calibration.passed}/${report.calibration.total} corridas en verde`);
  }
  if (report.conversations === 0) {
    lines.push("No corrió ninguna conversación: no hay tasas que mostrar.", "");
    return lines;
  }

  lines.push(`Agente medido: huella ${report.agent.fingerprint} (hash de los ${report.agent.files} archivos de agent/)`);
  lines.push(
    `Conversaciones: ${report.conversations} · sin ninguna aserción gate en rojo: ${report.conversationsPassed}` +
      ` (${percent(report.conversationsPassed / report.conversations).trim()})` +
      ` · con alguna en rojo: ${report.conversationsFailed} · errores de ejecución: ${report.executionErrors}`,
  );
  const unstable = report.assertions.find((entry) => entry.key === "infra-stable");
  if (unstable && unstable.passed < unstable.applicable) {
    lines.push(
      `Infraestructura: ${unstable.applicable - unstable.passed} de ${unstable.applicable} conversaciones se repitieron` +
        " por fallas del gateway (límite de tasa, cortes): las tasas miden la repetición, no el intento caído",
    );
  }
  const cost = report.cost;
  lines.push(
    `Costo del agente: ${usd(cost.totalUsd)} en total · ${usd(cost.perConversationUsd)} por conversación` +
      ` · ${cost.modelRequests} pedidos al modelo · ${cost.inputTokens} tokens de entrada (${cost.cachedTokens} de caché), ${cost.outputTokens} de salida` +
      (cost.conversationsWithoutCost > 0 ? ` · ${cost.conversationsWithoutCost} conversaciones sin costo reportado` : ""),
  );
  lines.push(`Duración: ${seconds}s`);

  lines.push("", "Por aserción (ok/n = conversaciones donde se cumplió / donde se ejercitó)");
  const width = Math.max(...report.assertions.map((entry) => entry.key.length), 10);
  lines.push(`  ${"aserción".padEnd(width)}  sev.    ok/n  tasa`);
  let scope: string | undefined;
  for (const entry of report.assertions) {
    const entryScope = SCOPE_TITLES[(PROPERTIES as Record<string, { scope: string }>)[entry.key]?.scope ?? "extra"];
    if (entryScope !== scope) {
      scope = entryScope;
      lines.push(`  ── ${scope} ──`);
    }
    const errored = entry.errored > 0 ? `  (${entry.errored} con error de ejecución)` : "";
    lines.push(
      `  ${entry.key.padEnd(width)}  ${(entry.severity === "gate" ? "gate" : "blanda").padEnd(6)}` +
        ` ${`${entry.passed}/${entry.applicable}`.padStart(5)}  ${percent(entry.rate)}${errored}`,
    );
  }

  lines.push("", "Por caso (conversaciones sin ninguna aserción gate en rojo)");
  const caseWidth = Math.max(...report.cases.map((entry) => entry.id.length), 4);
  for (const entry of report.cases) {
    const failing = Object.entries(entry.failedKeys)
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => `${key} ×${count}`)
      .join(", ");
    lines.push(
      `  ${entry.id.padEnd(caseWidth)}  ${`${entry.passed}/${entry.attempts}`.padStart(5)}  ${percent(entry.attempts === 0 ? 0 : entry.passed / entry.attempts)}` +
        (failing ? `  fallan: ${failing}` : ""),
    );
  }

  const failing = report.assertions.filter((entry) => entry.examples.length > 0);
  if (failing.length > 0) {
    lines.push("", "Fallas (hasta 2 ejemplos por aserción; el detalle completo está en los artefactos)");
    for (const entry of failing) {
      lines.push(`  ${entry.key}`);
      for (const example of entry.examples) lines.push(`    · ${truncate(example, 230)}`);
    }
  }
  lines.push("");
  return lines;
}

// ─── Reporter ───────────────────────────────────────────────────────────────────────────────────

/** El directorio de artefactos de la corrida que recién terminó: eve lo nombra con la hora. */
async function latestArtifactDirectory(): Promise<string | undefined> {
  const root = join(process.cwd(), ".eve", "evals");
  try {
    const names = (await readdir(root)).filter((name) => /^\d{4}-\d{2}-\d{2}T/.test(name)).sort();
    const latest = names.at(-1);
    return latest === undefined ? undefined : join(root, latest);
  } catch {
    return undefined;
  }
}

export function suiteSummaryReporter(): EvalReporter {
  const results: EveEvalResult[] = [];
  const tagsById = new Map<string, readonly string[]>();
  const agentRoot = join(process.cwd(), "agent");
  let agentAtStart: SuiteReport["agent"] | undefined;

  return {
    async onRunStart(evaluations: readonly EveEval[]) {
      for (const evaluation of evaluations) tagsById.set(evaluation.id, evaluation.tags ?? []);
      // La huella se toma ANTES de la primera conversación: es la versión del agente que se mide.
      agentAtStart = await fingerprintAgent(agentRoot);
    },
    onEvalComplete(result) {
      results.push(result);
    },
    async onRunComplete(summary: EveEvalRunSummary) {
      const agentAtEnd = await fingerprintAgent(agentRoot);
      const report = buildReport(results, tagsById, summary, agentAtStart ?? agentAtEnd);
      // Con `--json` stdout es sólo el JSON de eve: el resumen va por stderr para no ensuciarlo.
      const print = process.argv.includes("--json") ? console.error : console.log;
      for (const line of renderReport(report)) print(line);
      if (agentAtStart && agentAtStart.fingerprint !== agentAtEnd.fingerprint) {
        print(
          `⚠️  agent/ cambió DURANTE la corrida (huella ${agentAtStart.fingerprint} → ${agentAtEnd.fingerprint}): ` +
            "las conversaciones pueden haber corrido contra versiones distintas del agente.",
        );
      }

      const directory = await latestArtifactDirectory();
      if (directory !== undefined) {
        const file = join(directory, "suite-summary.json");
        await writeFile(file, JSON.stringify(report, null, 2));
        print(`Resumen en JSON: ${file}`);
      }
    },
  };
}
