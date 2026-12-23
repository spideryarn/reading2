import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  ADMISSION_POLICY_VERSION,
  decideAdmission,
  FIXED_RUN_PEAK_BYTES,
  PER_WORKER_PEAK_BYTES,
  readMemorySnapshot,
  readReserveBytes,
  resolveParallelWorkers,
  type MemorySnapshot,
} from "../vitest-admission.js";
import {
  admissionPayload,
  explainAdmission,
  parseAdmissionRequest,
} from "../tools/fleet/routes-admission.js";
import type { AdmissionPayload, AdmissionRequest } from "../tools/fleet/wire.js";
import { admissionDeps } from "./helpers/admission-answer.js";

const dirs: string[] = [];
const previousOverride = process.env.VITEST_MAX_WORKERS;

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  if (previousOverride === undefined) delete process.env.VITEST_MAX_WORKERS;
  else process.env.VITEST_MAX_WORKERS = previousOverride;
});

function tempFile(name: string, contents?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "fleet-admission-"));
  dirs.push(dir);
  const file = join(dir, name);
  if (contents !== undefined) writeFileSync(file, contents);
  return file;
}

function request(kind: AdmissionRequest["kind"] = "test"): AdmissionRequest {
  return { kind, cost: "heavy", owner: null, requestedAtClientMs: 1_789_000_000_000 };
}

function linux(availableBytes: number): MemorySnapshot {
  return { kind: "linux", availableBytes, swapTotalBytes: 0, swapFreeBytes: 0 };
}

type ForecastInput = { snapshot: MemorySnapshot; reserveBytes: number; nominalWorkers: number; policyVersion: number };

function values(over: Partial<ForecastInput> = {}): ForecastInput {
  return {
    snapshot: linux(FIXED_RUN_PEAK_BYTES + 10 * PER_WORKER_PEAK_BYTES),
    reserveBytes: 1,
    nominalWorkers: 2,
    policyVersion: ADMISSION_POLICY_VERSION,
    ...over,
  };
}

/** The gate's real decision, in the page's terms. */
function explain(input: ForecastInput): ReturnType<typeof explainAdmission> {
  const { policyVersion, nominalWorkers } = input;
  return explainAdmission({ policyVersion, forecast: { kind: "decided", nominalWorkers, decision: decideAdmission(input) } });
}

function allStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(allStrings);
  if (value !== null && typeof value === "object") return Object.values(value).flatMap(allStrings);
  return [];
}

describe("the gate forecast", () => {
  it("carries the gate's own low-memory refusal, including its nothing-was-verified warning", () => {
    const input = values({ snapshot: linux(0) });
    const gate = decideAdmission(input);
    expect(gate.kind).toBe("refuse");

    const answer = explain(input);
    expect(answer.outcome).toEqual({
      kind: "would-refuse",
      forecastCallMessage: gate.kind === "refuse" ? gate.message : "",
      messageContext: "dashboard-forecast-call",
    });
    expect(answer.outcome.kind === "would-refuse" ? answer.outcome.forecastCallMessage : "").toContain(
      "NO TESTS RAN AND NOTHING WAS VERIFIED",
    );
  });

  it("reports an unreadable Linux memory check as the gate's would-refuse, not unknown", () => {
    const reserveBytes = 1024;
    const snapshot = readMemorySnapshot(tempFile("absent-meminfo"));
    const gate = decideAdmission({ nominalWorkers: 2, snapshot, reserveBytes });
    expect(snapshot.kind).toBe("broken");
    expect(gate.kind).toBe("refuse");

    const answer = explain(values({ snapshot, reserveBytes }));
    expect(answer.outcome).toEqual({
      kind: "would-refuse",
      forecastCallMessage: gate.kind === "refuse" ? gate.message : "",
      messageContext: "dashboard-forecast-call",
    });
    expect(answer.outcome.kind === "would-refuse" ? answer.outcome.forecastCallMessage : "").toContain("broken check");
  });

  it("reports an absent reserve file as not-applicable", () => {
    const missing = tempFile("absent-reserve");
    const answer = admissionPayload(admissionDeps({ readReserveBytes: () => readReserveBytes(missing) }), request());
    expect(answer.outcome.kind).toBe("not-applicable");
  });

  it("reports an empty reserve file as unknown and carries the reader's message", () => {
    const file = tempFile("empty-reserve", "");
    let thrown = "";
    try {
      readReserveBytes(file);
    } catch (error) {
      thrown = error instanceof Error ? error.message : String(error);
    }
    const answer = admissionPayload(admissionDeps({ readReserveBytes: () => readReserveBytes(file) }), request());
    expect(answer.outcome).toEqual({ kind: "unknown", why: thrown });
    expect(thrown).toContain("exists but is empty");
  });

  it("reports a non-numeric reserve file as unknown and carries the reader's message", () => {
    const file = tempFile("garbage-reserve", "many");
    let thrown = "";
    try {
      readReserveBytes(file);
    } catch (error) {
      thrown = error instanceof Error ? error.message : String(error);
    }
    const answer = admissionPayload(admissionDeps({ readReserveBytes: () => readReserveBytes(file) }), request());
    expect(answer.outcome).toEqual({ kind: "unknown", why: thrown });
    expect(thrown).toContain("must be a positive number");
  });

  it("reports a bad worker-count file as unknown and carries the reader's message", () => {
    const file = tempFile("garbage-workers", "1.5");
    let thrown = "";
    try {
      resolveParallelWorkers(file);
    } catch (error) {
      thrown = error instanceof Error ? error.message : String(error);
    }
    const answer = admissionPayload(
      admissionDeps({ resolveParallelWorkers: () => resolveParallelWorkers(file) }),
      request(),
    );
    expect(answer.outcome).toEqual({ kind: "unknown", why: thrown });
    expect(thrown).toContain("must be a whole number of workers");
  });

  it("uses the config's worker-memory-reserve read order when more than one input is broken", () => {
    const order: string[] = [];
    const answer = admissionPayload(
      admissionDeps({
        resolveParallelWorkers: () => {
          order.push("workers");
          return 2;
        },
        readMemorySnapshot: () => {
          order.push("memory");
          return { kind: "broken", why: "memory also broke" };
        },
        readReserveBytes: () => {
          order.push("reserve");
          throw new Error("reserve also broke");
        },
      }),
      request(),
    );
    expect(order).toEqual(["workers", "memory", "reserve"]);
    expect(answer.outcome).toEqual({ kind: "unknown", why: "reserve also broke" });
  });

  it("reports would-reduce when the gate's capacity is below the machine's nominal ask", () => {
    const reserveBytes = 1024;
    const snapshot = linux(reserveBytes + FIXED_RUN_PEAK_BYTES + PER_WORKER_PEAK_BYTES);
    const gate = decideAdmission({ nominalWorkers: 3, snapshot, reserveBytes });
    expect(gate.kind).toBe("admit");

    const answer = explain(values({ snapshot, reserveBytes, nominalWorkers: 3 }));
    expect(answer.outcome.kind).toBe("would-reduce");
    if (answer.outcome.kind === "would-reduce" && gate.kind === "admit") {
      expect(answer.outcome.workers).toBe(gate.workers);
      expect(answer.outcome.capacity).toBe(gate.capacity);
    }
  });

  it("reports would-admit when capacity equals or exceeds the machine's nominal ask", () => {
    const reserveBytes = 1024;
    for (const capacity of [3, 4]) {
      const snapshot = linux(reserveBytes + FIXED_RUN_PEAK_BYTES + capacity * PER_WORKER_PEAK_BYTES);
      const answer = explain(values({ snapshot, reserveBytes, nominalWorkers: 3 }));
      expect(answer.outcome.kind).toBe("would-admit");
    }
  });

  it("withholds unfamiliar policy prose while retaining the gate's live numbers", () => {
    const gate = decideAdmission(values());
    expect(gate.kind).toBe("admit");

    const answer = explain(values({ policyVersion: 999 }));
    expect(answer.label).toBe("forecast");
    if (answer.label !== "forecast") throw new Error("a test request did not produce a forecast");
    expect(answer.policy).toEqual({
      gateVersion: 999,
      explanation: null,
      whyWithheld: "this dashboard has no explanation for admission policy v999; policy wording is withheld",
    });
    expect(answer.outcome).toMatchObject(
      gate.kind === "admit"
        ? { workers: gate.workers, capacity: gate.capacity, availableBytes: gate.availableBytes, reserveBytes: gate.reserveBytes }
        : {},
    );
  });

  it("does not claim there are live numbers when an unfamiliar policy could not be asked", () => {
    const answer = admissionPayload(
      admissionDeps({
        policyVersion: 999,
        resolveParallelWorkers: () => {
          throw new Error("workers unavailable");
        },
      }),
      request(),
    );

    expect(answer.label).toBe("forecast");
    if (answer.label !== "forecast") throw new Error("a test request did not produce a forecast");
    expect(answer.outcome).toEqual({ kind: "unknown", why: "workers unavailable" });
    expect(answer.policy.whyWithheld).toBe(
      "this dashboard has no explanation for admission policy v999; policy wording is withheld",
    );
  });

  it("describes the gate without copying its arithmetic or calling its fixed allowance measured", () => {
    const answer = explain(values());
    expect(answer.label).toBe("forecast");
    if (answer.label !== "forecast") throw new Error("a test request did not produce a forecast");
    expect(answer.policy.explanation).toContain("its calibrated test-run cost model");
    expect(answer.policy.explanation).not.toContain("measured fixed run cost");
    expect(answer.policy.explanation).not.toContain("remaining memory into worker capacity");
  });

  it.each(["review", "browser"] as const)("answers %s with not-modelled, whatever the gate said about tests", (kind) => {
    const answer = admissionPayload(admissionDeps(), request(kind));
    expect(answer.label).toBe("not-modelled");
    expect(answer.outcome).toEqual({
      kind: "not-modelled",
      why: `no measured cost model or launch gate exists for ${kind} work`,
    });
  });

  it("preserves VITEST_MAX_WORKERS while forecasting the machine default", () => {
    const file = tempFile("workers", "3");
    process.env.VITEST_MAX_WORKERS = "7";
    const deps = admissionDeps({ resolveParallelWorkers: () => resolveParallelWorkers(file) });

    const answer = admissionPayload(deps, request());

    expect(process.env.VITEST_MAX_WORKERS).toBe("7");
    expect(answer.outcome).toMatchObject({ nominalWorkers: 3, nominalWorkersSource: "machine-default" });
  });

  it("gives two successive forecasts the same machine-default worker ask", () => {
    const file = tempFile("workers", "3");
    process.env.VITEST_MAX_WORKERS = "7";
    const deps = admissionDeps({ resolveParallelWorkers: () => resolveParallelWorkers(file) });

    const first = admissionPayload(deps, request());
    const second = admissionPayload(deps, request());

    expect(first).toEqual(second);
    expect(first.outcome).toMatchObject({ nominalWorkers: 3 });
  });

  it.each([
    ["present", "7"],
    ["absent", undefined],
  ] as const)("restores a %s VITEST_MAX_WORKERS when the worker reader throws", (_state, before) => {
    if (before === undefined) delete process.env.VITEST_MAX_WORKERS;
    else process.env.VITEST_MAX_WORKERS = before;

    const answer = admissionPayload(
      admissionDeps({
        resolveParallelWorkers: () => {
          process.env.VITEST_MAX_WORKERS = "reader mutation";
          throw new Error("workers broke");
        },
      }),
      request(),
    );

    expect(answer.outcome).toEqual({ kind: "unknown", why: "workers broke" });
    expect(process.env.VITEST_MAX_WORKERS).toBe(before);
  });

  it("turns an unexpectedly thrown memory reader into unknown instead of escaping the payload", () => {
    const answer = admissionPayload(
      admissionDeps({
        readMemorySnapshot: () => {
          throw new Error("memory reader exploded");
        },
      }),
      request(),
    );

    expect(answer.outcome).toEqual({ kind: "unknown", why: "memory reader exploded" });
  });

  it.each(["workers", "memory", "reserve"] as const)(
    "gives an unknown outcome a non-blank reason when the %s reader throws a blank Error",
    (reader) => {
      const throwing = () => {
        throw new Error("");
      };
      const answer = admissionPayload(
        admissionDeps({
          ...(reader === "workers" ? { resolveParallelWorkers: throwing } : {}),
          ...(reader === "memory" ? { readMemorySnapshot: throwing } : {}),
          ...(reader === "reserve" ? { readReserveBytes: throwing } : {}),
        }),
        request(),
      );

      expect(answer.outcome).toEqual({ kind: "unknown", why: "Error" });
    },
  );

  it.each([0, "0"])("gives an unknown outcome a reason when a reader throws %j instead of an Error", (cause) => {
    const answer = admissionPayload(
      admissionDeps({
        resolveParallelWorkers: () => {
          throw cause;
        },
      }),
      request(),
    );

    expect(answer.outcome).toEqual({ kind: "unknown", why: "unexpected failure (thrown value: 0)" });
  });

  it("gives an unknown outcome a reason when a blank Error also has a blank name", () => {
    const answer = admissionPayload(
      admissionDeps({
        readMemorySnapshot: () => {
          const error = new Error("");
          error.name = "   ";
          throw error;
        },
      }),
      request(),
    );

    expect(answer.outcome).toEqual({ kind: "unknown", why: "unknown failure" });
  });

  it("puts the command-line override caveat only on outcomes that report a worker forecast", () => {
    const numeric = admissionPayload(admissionDeps(), request());
    const refused = admissionPayload(admissionDeps({ readMemorySnapshot: () => linux(0) }), request());
    const notApplicable = admissionPayload(admissionDeps({ readReserveBytes: () => undefined }), request());
    const unknown = admissionPayload(
      admissionDeps({
        readReserveBytes: () => {
          throw new Error("reserve broke");
        },
      }),
      request(),
    );
    const notModelled = admissionPayload(admissionDeps(), request("browser"));

    for (const answer of [numeric, refused, notApplicable, unknown, notModelled]) {
      expect(answer).not.toHaveProperty("caveat");
    }
    expect(numeric.outcome).toMatchObject({
      caveat: "A reduced worker count is the config default; --maxWorkers on the command line overrides it.",
    });
    for (const answer of [refused, notApplicable, unknown, notModelled]) {
      expect(answer.outcome).not.toHaveProperty("caveat");
    }
  });

  it("names a would-refuse message as output from the dashboard's forecast call", () => {
    const answer = explain(values({ snapshot: linux(0) }));
    expect(answer.outcome).toHaveProperty("kind", "would-refuse");
    expect(answer.outcome).toMatchObject({ messageContext: "dashboard-forecast-call" });
    expect(answer.outcome).toHaveProperty("forecastCallMessage");
    expect(answer.outcome).not.toHaveProperty("why");
  });

  it("does not attach the test gate's policy to work the gate does not model", () => {
    for (const kind of ["review", "browser"] as const) {
      const answer = admissionPayload(admissionDeps(), request(kind));
      expect(answer).not.toHaveProperty("policy");
    }
  });

  it("uses only honest labels and carries the command-line override caveat", () => {
    const clientTimedRequest = { ...request(), requestedAtClientMs: 123 };
    const observationOrder: string[] = [];
    const timedDeps = admissionDeps({
      resolveParallelWorkers: () => {
        observationOrder.push("workers");
        return 2;
      },
      readMemorySnapshot: () => {
        observationOrder.push("memory");
        return linux(FIXED_RUN_PEAK_BYTES + 10 * PER_WORKER_PEAK_BYTES);
      },
      readReserveBytes: () => {
        observationOrder.push("reserve");
        return 1;
      },
    });
    const forecasts: AdmissionPayload[] = [
      admissionPayload(timedDeps, clientTimedRequest),
      admissionPayload(admissionDeps(), request("review")),
      admissionPayload(admissionDeps({ readReserveBytes: () => undefined }), request()),
    ];
    expect(forecasts.flatMap(allStrings)).not.toContain("enforced");
    expect(forecasts[0]?.label).toBe("forecast");
    expect(forecasts[0]?.outcome).toMatchObject({
      caveat:
        "A reduced worker count is the config default; --maxWorkers on the command line overrides it.",
    });
    expect(forecasts[0]).toMatchObject({ computedAtMs: 1_789_000_000_000 });
    expect(forecasts[0]?.request.requestedAtClientMs).toBe(123);
    expect(observationOrder).toEqual(["workers", "memory", "reserve"]);
  });
});

describe("parseAdmissionRequest", () => {
  it("defaults a URL with no query string to a test forecast", () => {
    expect(parseAdmissionRequest("/api/admission")).toEqual({
      kind: "test",
      cost: null,
      owner: null,
      /* Null rather than an instant: no caller over HTTP supplies a clock, and
         this function does not have one to lend it. See the function's header
         and tests/fleet-admission-route.test.ts § "the caller's clock". */
      requestedAtClientMs: null,
    });
  });

  it("defaults an unknown kind to test", () => {
    expect(parseAdmissionRequest("/api/admission?kind=compile").kind).toBe("test");
  });

  it("accepts the two declared non-test kinds", () => {
    expect(parseAdmissionRequest("/api/admission?kind=review").kind).toBe("review");
    expect(parseAdmissionRequest("/api/admission?kind=browser").kind).toBe("browser");
  });

  it("ignores cost even when it is supplied", () => {
    expect(parseAdmissionRequest("/api/admission?kind=test&cost=light").cost).toBeNull();
  });

  it("never throws or returns NaN for junk", () => {
    expect(() => parseAdmissionRequest("%%%not a URL%%%?kind=%E0%A4%A")).not.toThrow();
    const parsed = parseAdmissionRequest("%%%not a URL%%%?kind=%E0%A4%A");
    expect(parsed.kind).toBe("test");
    expect(parsed.requestedAtClientMs).toBeNull();
    expect(Object.values(parsed).some((value) => typeof value === "number" && Number.isNaN(value))).toBe(false);
  });
});
