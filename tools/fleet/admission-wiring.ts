/**
 * The admission composition in one importable place.
 *
 * `server.ts` cannot be imported without binding its live port. Keeping the
 * real readers and the route together here lets a join test drive the same
 * construction production mounts, rather than rebuilding a second set of deps
 * that could stay green after the server's wire was cut.
 *
 * Two tasks run behind the route on one cadence: the process census, which is
 * this tool's, and the forecast, which is the app's and is asked for by running
 * `scripts/admission-report.ts` in its checkout.
 */
import { ADMISSION_CENSUS_CADENCE_MS } from "./admission-constants.js";
import { readProcRows, startCensusTask } from "./admission-census.js";
import type { AdmissionReport } from "./admission-wire.js";
import { appReading, runAppCommand, type AppAnswer } from "./app-command.js";
import { admissionCommand } from "./app-reports.js";
import type { AppTargetReading } from "./app-target.js";
import type { ProbeOwner } from "./child.js";
import { admissionRoute, type AdmissionRouteDeps } from "./routes-admission.js";
import type { AdmissionCensusState } from "./wire.js";

type AdmissionCensus = {
  read(): AdmissionCensusState;
  stop(): void;
};

function unstartedCensus(startedAtMs: number): AdmissionCensus {
  const state: AdmissionCensusState = { kind: "not-yet-computed", label: "observed", startedAtMs };
  return { read: () => state, stop: () => undefined };
}

export type Admission = {
  deps: AdmissionRouteDeps;
  route: ReturnType<typeof admissionRoute>;
  /** Ask the app now. The timer calls this; overlapping calls share one run. */
  refresh(): Promise<AppAnswer<AdmissionReport>>;
  stop(): void;
};

export function makeAdmission(options: {
  nowMs?: (() => number) | undefined;
  app?: AppTargetReading | undefined;
  owner?: ProbeOwner | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  census?: AdmissionCensus | undefined;
  readRows?: Parameters<typeof startCensusTask>[0]["readRows"] | undefined;
  cadenceMs?: number | undefined;
  /** False starts neither task; a test then calls `refresh` itself. */
  autostart?: boolean | undefined;
} = {}): Admission {
  const nowMs = options.nowMs ?? (() => Date.now());
  const censusCadenceMs = options.cadenceMs ?? ADMISSION_CENSUS_CADENCE_MS;
  const census =
    options.census ??
    (options.autostart === false
      ? unstartedCensus(nowMs())
      : startCensusTask({
          readRows: options.readRows ?? (() => readProcRows()),
          cadenceMs: censusCadenceMs,
          nowMs,
        }));

  const reading = appReading(
    () => runAppCommand(admissionCommand, { app: options.app, owner: options.owner, env: options.env }),
    { nowMs, onFailure: (why) => console.error(`admission: ${why}`) },
  );
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  // Chained from the end of each ask, so a slow app is asked less often, never twice at once.
  const turn = async (): Promise<void> => {
    await reading.refresh();
    if (stopped) return;
    timer = setTimeout(() => void turn(), censusCadenceMs);
    timer.unref();
  };
  if (options.autostart !== false) void turn();

  const deps: AdmissionRouteDeps = { nowMs, latest: reading.latest, readCensus: () => census.read(), censusCadenceMs };
  return {
    deps,
    route: admissionRoute(deps),
    refresh: reading.refresh,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      census.stop();
    },
  };
}
