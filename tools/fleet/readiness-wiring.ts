/**
 * The readiness composition, in one importable place: `server.ts` cannot be
 * imported by a test without binding its port, so it holds only a call to this,
 * and the test drives the same function (see `health-wiring.ts`).
 *
 * **Everything expensive happens on the timer, never in a request.** A refresh
 * runs the app's `scripts/readiness-report.ts` in a child process, which does the
 * git, the directory scan and the `tmux ls`; the route serves what the last
 * refresh said. The page is told how old that is.
 */
import { appTarget, type AppTargetReading } from "./app-target.js";
import { appReading, runAppCommand } from "./app-command.js";
import { readinessSnapshotCommand } from "./app-reports.js";
import type { ProbeOwner } from "./child.js";
import { readinessRoute } from "./routes-readiness.js";

export type ReadinessWiring = {
  route: ReturnType<typeof readinessRoute>;
  /** Ask the app again. Callers that overlap share one run. Never rejects. */
  refresh(): Promise<void>;
  /** What to say at startup: which checkout is asked, or why none is. */
  lines: { log: string[]; error: string[] };
};

export function makeReadiness(options: {
  refreshMs: number;
  app?: AppTargetReading | undefined;
  owner?: ProbeOwner | undefined;
  onFailure?: ((why: string) => void) | undefined;
}): ReadinessWiring {
  const app = options.app ?? appTarget();
  const reading = appReading(
    () => runAppCommand(readinessSnapshotCommand, { app, owner: options.owner }),
    { onFailure: options.onFailure ?? ((why) => console.error(`readiness: ${why}`)) },
  );
  return {
    route: readinessRoute({ latest: reading.latest, refreshMs: options.refreshMs }),
    refresh: async () => void (await reading.refresh()),
    lines: app.ok
      ? { log: [`readiness → asked of ${app.target.dir}`], error: [] }
      : { log: [], error: [`readiness cannot be read: ${app.why}`] },
  };
}
