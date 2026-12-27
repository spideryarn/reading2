#!/usr/bin/env -S npx tsx
/**
 * What this checkout knows about whether dev is green, as one JSON document on
 * stdout. **Read-only**: it creates, prunes and fetches nothing.
 *
 *   npx tsx scripts/readiness-report.ts snapshot
 *       the verdict, its evidence and the day behind it: the Readiness tab
 *   npx tsx scripts/readiness-report.ts streak --dev-sha <40 hex>
 *       how long dev has been undeployable, and which files are not a release:
 *       the Overseer's watchdog. The caller fetches, then names the commit.
 *
 *   npx tsx scripts/readiness-report.ts last-runs
 *       how the readiness loop's last two full runs ended, however far apart: what needs the Overseer
 *
 * This is the seam between the app and the control plane
 * (docs/plans/261223a-pull-the-overseer-fleet-dashboard-and-gjd-remote-into-their-own-repo.md,
 * D5). The dashboard and the watchdog run it and import nothing behind it.
 * **A change a reader could misread bumps the schema number**, which the reader
 * then refuses by name: tools/fleet/readiness-wire.ts.
 *
 * Exit 0 means a document was printed, and it may say "could not read". Anything
 * else means no document, with the reason on stderr.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { isMain } from "../src/is-main.js";
import { collectReadiness, WINDOW_HOURS, type ReadinessSnapshot } from "../tools/readiness/readiness-collect.js";
import { openReadinessStoreForRead, RETENTION_MS, storeStateOf, type ReadOnlyStore, type StoreState } from "../tools/readiness/readiness-store.js";
import { READINESS_WINDOW_MS, readReadinessStreak, type ReadinessStreak } from "../tools/readiness/readiness-streak.js";
import { NOT_RELEASE_PATHS } from "./changelog/release-paths.js";

export const READINESS_REPORT_SCHEMA = 2;

export type ReadinessSnapshotReport = {
  schema: typeof READINESS_REPORT_SCHEMA;
  kind: "readiness-snapshot";
  store: StoreState;
  windowHours: number;
  snapshot: ReadinessSnapshot;
};

export type ReadinessStreakReport = {
  schema: typeof READINESS_REPORT_SCHEMA;
  kind: "readiness-streak";
  /** The commit asked about, back again, so an answer cannot be read as being about another. */
  devSha: string;
  store: StoreState;
  windowMs: number;
  streak: ReadinessStreak;
  /** A commit touching only these records a deploy and is not itself undeployed work. */
  notReleasePaths: readonly string[];
};

/**
 * The loop runs only when somebody asks, so its last two runs can be days apart, outside the
 * snapshot's day. Runs still going are left out; one that ended with no verdict is not.
 */
export type ReadinessLastRunsReport = {
  schema: typeof READINESS_REPORT_SCHEMA;
  kind: "readiness-last-runs";
  /** Newest first, at most two. */
  runs: { runId: string; sha: string | null; at: string; state: "pass" | "fail" | "void"; failedFiles: string[] }[];
};

const USAGE = "usage: readiness-report.ts snapshot | streak --dev-sha <40 hex> | last-runs";

export function readinessLastRuns(store: ReadOnlyStore = openReadinessStoreForRead(), nowMs: number = Date.now()): ReadinessLastRunsReport {
  const report = (runs: ReadinessLastRunsReport["runs"]): ReadinessLastRunsReport => ({ schema: READINESS_REPORT_SCHEMA, kind: "readiness-last-runs", runs });
  if (store.kind === "absent") return report([]);
  if (store.kind !== "open") throw new Error(`the readiness store could not be read: ${store.why}`);
  const { readings, unreadable } = store.read({ sinceMs: nowMs - RETENTION_MS, nowMs });
  // One of them might be the newest run.
  if (unreadable.length > 0) throw new Error(`${unreadable.length} readiness record(s) could not be read: ${unreadable.map((one) => one.file).join(", ")}`);
  const runs: ReadinessLastRunsReport["runs"] = [];
  for (const { record, state, atMs } of readings) {
    if (state === "running" || record.scope !== "full" || record.check !== "check" || record.preparation?.by !== "readiness-loop") continue;
    const failed = record.state === "finished" ? (record.failedTestFiles?.files ?? []) : [];
    runs.push({
      runId: record.runId,
      sha: record.treeAtStart.kind === "known" ? record.treeAtStart.sha : null,
      at: new Date(atMs).toISOString(),
      state,
      failedFiles: [...failed],
    });
  }
  return report(runs.reverse().slice(0, 2));
}

/** The store is opened once and handed on, so the document cannot call it unreadable and quote it too. */
export function readinessReport(
  argv: readonly string[],
  checkout: string,
  openStore: () => ReadOnlyStore = openReadinessStoreForRead,
): ReadinessSnapshotReport | ReadinessStreakReport {
  const { positionals, values } = parseArgs({ args: [...argv], allowPositionals: true, options: { "dev-sha": { type: "string" } } });
  const devSha = values["dev-sha"];
  if (positionals.length === 1 && positionals[0] === "snapshot" && devSha === undefined) {
    const store = openStore();
    return {
      schema: READINESS_REPORT_SCHEMA,
      kind: "readiness-snapshot",
      store: storeStateOf(store),
      windowHours: WINDOW_HOURS,
      snapshot: collectReadiness({ primary: checkout, store }),
    };
  }
  if (positionals.length === 1 && positionals[0] === "streak" && devSha !== undefined && /^[0-9a-f]{40}$/.test(devSha)) {
    const store = openStore();
    return {
      schema: READINESS_REPORT_SCHEMA,
      kind: "readiness-streak",
      devSha,
      store: storeStateOf(store),
      windowMs: READINESS_WINDOW_MS,
      streak: readReadinessStreak(checkout, devSha, Date.now, store),
      notReleasePaths: NOT_RELEASE_PATHS,
    };
  }
  throw new Error(USAGE);
}

if (isMain(import.meta.url)) {
  try {
    const checkout = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    // Not process.exit(): a snapshot is bigger than a pipe holds, and exiting would cut it short.
    const argv = process.argv.slice(2);
    const report = argv.length === 1 && argv[0] === "last-runs" ? readinessLastRuns() : readinessReport(argv, checkout);
    process.stdout.write(`${JSON.stringify(report)}\n`);
  } catch (cause) {
    console.error(`readiness-report: ${cause instanceof Error ? cause.message : String(cause)}`);
    process.exitCode = 1;
  }
}
