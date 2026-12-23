/**
 * `GET /api/admission` — what the existing Vitest gate would say right now.
 *
 * This route forecasts; it reserves nothing and changes no launch. The gate is
 * the app's and the sole owner of its arithmetic, so this module carries its
 * result and message instead of restating thresholds.
 *
 * **It runs nothing in a request.** The app is asked on a timer
 * (`admission-wiring.ts`) and this serves the last answer, at most one cadence
 * old and stamped with when the app computed it. An app that could not be asked
 * is an `unknown` forecast and an `unreadable` journal, each with the reason.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

import type { AdmissionReport } from "./admission-wire.js";
import type { LatestAnswer } from "./app-command.js";
import type {
  AdmissionCensusState,
  AdmissionOutcome,
  AdmissionPayload,
  AdmissionPolicy,
  AdmissionRefusalJournal,
  AdmissionRequest,
} from "./wire.js";

export const ADMISSION_PATH = "/api/admission";

export type AdmissionRouteDeps = {
  nowMs(): number;
  /** The outcome of the last ask, failures included. */
  latest(): LatestAnswer<AdmissionReport>;
  readCensus(): AdmissionCensusState;
  censusCadenceMs: number;
};

type AdmissionExplanation =
  | {
      label: "forecast";
      policy: AdmissionPolicy;
      outcome: Exclude<AdmissionOutcome, { kind: "not-modelled" }>;
    }
  | {
      label: "not-modelled";
      outcome: Extract<AdmissionOutcome, { kind: "not-modelled" }>;
    };

const CAVEAT = "A reduced worker count is the config default; --maxWorkers on the command line overrides it.";

const EXPLANATIONS: Readonly<Record<number, string>> = {
  1:
    "The gate uses the machine's current available memory and its calibrated test-run cost model " +
    "to forecast whether a run fits and, if so, how many workers the config should ask for.",
};

function message(cause: unknown): string {
  if (cause instanceof Error) {
    if (cause.message.trim() !== "") return cause.message;
    return cause.name.trim() === "" ? "unknown failure" : cause.name;
  }
  try {
    const rendered = String(cause);
    if (rendered.trim() === "") return "unknown failure";
    return `unexpected failure (thrown value: ${rendered})`;
  } catch {
    return "unknown failure";
  }
}

function policyFor(version: number): AdmissionPolicy {
  const explanation = EXPLANATIONS[version];
  if (explanation !== undefined) return { gateVersion: version, explanation, whyWithheld: null };
  return {
    gateVersion: version,
    explanation: null,
    whyWithheld: `this dashboard has no explanation for admission policy v${version}; policy wording is withheld`,
  };
}

function notModelledExplanation(request: AdmissionRequest): AdmissionExplanation {
  return {
    label: "not-modelled",
    outcome: {
      kind: "not-modelled",
      why: `no measured cost model or launch gate exists for ${request.kind} work`,
    },
  };
}

/** What the last ask established. Without a report there is no policy version, no forecast and no journal, and each says why. */
type Known = { computedAtMs: number; journal: AdmissionRefusalJournal } & (
  | { report: AdmissionReport }
  | { report: null; why: string }
);

function known(deps: AdmissionRouteDeps): Known {
  const latest = deps.latest();
  if (latest.kind === "answered" && latest.answer.ok) {
    const report = latest.answer.value;
    return { report, computedAtMs: report.computedAtMs, journal: report.journal };
  }
  const [why, computedAtMs] =
    latest.kind === "none-yet" || latest.answer.ok
      ? ["this dashboard has not finished asking the app about test admission yet", deps.nowMs()] as const
      : [latest.answer.why, latest.atMs] as const;
  return { report: null, why, computedAtMs, journal: { kind: "unreadable", why } };
}

function payload(
  deps: AdmissionRouteDeps,
  request: AdmissionRequest,
  answer: Known,
  explanation: AdmissionExplanation,
): AdmissionPayload {
  let census: AdmissionCensusState;
  try {
    census = deps.readCensus();
  } catch (cause) {
    census = {
      kind: "failed",
      label: "observed",
      why: `reading the admission census threw: ${message(cause)}`,
      failedAtMs: deps.nowMs(),
      cadenceMs: deps.censusCadenceMs,
      lastGood: null,
    };
  }
  const base = { schema: 1 as const, request, computedAtMs: answer.computedAtMs, journal: answer.journal, census };
  if (explanation.label === "forecast") {
    return {
      ...base,
      label: explanation.label,
      policy: explanation.policy,
      outcome: explanation.outcome,
    };
  }
  return { ...base, label: explanation.label, outcome: explanation.outcome };
}

/**
 * Read the sole active query field. The remaining request fields deliberately
 * describe defaults, not a second half-hidden query API.
 *
 * **`requestedAtClientMs` is null here, and filling it would be a lie.** The
 * wire documents it as the CALLER's clock; no caller over HTTP supplies one,
 * and this function has only the server's. An earlier version stamped it from
 * `deps.nowMs()`, which is the server's instant wearing the caller's name — the
 * quiet kind of wrong, because a later queue reading the field would sort on
 * server time believing it held client time, or believe it held client data it
 * never received. The server's own instant has a home and it is
 * `AdmissionPayload.computedAtMs`. `tests/fleet-admission-route.test.ts` §
 * "the caller's clock" pins both halves.
 *
 * Both caller-owned fields stay on the type for the next admission owner, which
 * will have a real requester to hear a cost and a time from. This route fills
 * neither. That future owner will stamp its own arrival time as `receivedAtMs`
 * rather than trusting the caller's clock.
 */
export function parseAdmissionRequest(url: string): AdmissionRequest {
  let kind: AdmissionRequest["kind"] = "test";
  try {
    const asked = new URL(url, "http://fleet.invalid").searchParams.get("kind");
    if (asked === "review" || asked === "browser" || asked === "test") kind = asked;
  } catch {
    // A malformed dashboard URL asks the useful default question rather than blanking the card.
  }
  return { kind, cost: null, owner: null, requestedAtClientMs: null };
}

/** The app's answer in the page's terms. */
export function explainAdmission(report: Pick<AdmissionReport, "policyVersion" | "forecast">): AdmissionExplanation {
  const policy = policyFor(report.policyVersion);
  const { forecast } = report;
  if (forecast.kind === "unknown") return { label: "forecast", policy, outcome: { kind: "unknown", why: forecast.why } };
  const { decision, nominalWorkers } = forecast;
  if (decision.kind === "not-applicable") {
    return { label: "forecast", policy, outcome: { kind: "not-applicable", why: decision.why } };
  }
  if (decision.kind === "refuse") {
    return {
      label: "forecast",
      policy,
      outcome: {
        kind: "would-refuse",
        forecastCallMessage: decision.message,
        messageContext: "dashboard-forecast-call",
      },
    };
  }
  return {
    label: "forecast",
    policy,
    outcome: {
      kind: decision.workers < nominalWorkers ? "would-reduce" : "would-admit",
      nominalWorkers,
      nominalWorkersSource: "machine-default",
      workers: decision.workers,
      capacity: decision.capacity,
      availableBytes: decision.availableBytes,
      reserveBytes: decision.reserveBytes,
      caveat: CAVEAT,
    },
  };
}

export function admissionPayload(deps: AdmissionRouteDeps, request: AdmissionRequest): AdmissionPayload {
  const answer = known(deps);
  if (request.kind !== "test") return payload(deps, request, answer, notModelledExplanation(request));
  if (answer.report !== null) return payload(deps, request, answer, explainAdmission(answer.report));
  return payload(deps, request, answer, {
    label: "forecast",
    policy: { gateVersion: null, explanation: null, whyWithheld: "the app did not answer, so which admission policy it runs is not known" },
    outcome: { kind: "unknown", why: answer.why },
  });
}

/** Mount the forecast without widening its path prefix into extra routes. */
export function admissionRoute(deps: AdmissionRouteDeps): {
  handle(req: IncomingMessage, res: ServerResponse): boolean;
} {
  return {
    handle(req, res): boolean {
      const url = req.url ?? "/";
      if (!url.startsWith(ADMISSION_PATH)) return false;
      const path = url.split("?")[0] ?? "";
      if (path !== ADMISSION_PATH) {
        res.writeHead(404, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(
          req.method === "HEAD"
            ? undefined
            : JSON.stringify({ error: "route-not-found", why: `no such route: ${path}` }),
        );
        return true;
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, {
          "content-type": "application/json",
          "cache-control": "no-store",
          allow: "GET, HEAD",
        });
        res.end(
          JSON.stringify({
            error: "method-not-allowed",
            why: "this admission route is read-only; use GET or HEAD",
          }),
        );
        return true;
      }

      let body: string;
      try {
        const request = parseAdmissionRequest(url);
        body = JSON.stringify(admissionPayload(deps, request));
      } catch (cause) {
        res.writeHead(500, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(
          req.method === "HEAD"
            ? undefined
            : JSON.stringify({
                error: "internal-error",
                why: `building the admission answer threw: ${message(cause)}`,
              }),
        );
        return true;
      }
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(req.method === "HEAD" ? undefined : body);
      return true;
    },
  };
}
