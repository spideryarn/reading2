/**
 * **`push-env` for a repo with no typed allowlist** — names out of a
 * `.env.local`, the checklist that follows, and the file that remembers what was
 * ticked.
 *
 * The test this file exists for is the first one: **one `.env.local` whose
 * every value is a distinct sentinel, and every sink asserted at once.** Eight
 * separate leak tests would each be true and the eighth sink would still be the
 * one nobody wrote — GPT Sol's review of the plan, finding 6. It was watched
 * going red by putting the offending line into a problem string
 * (`line ${i + 1}: ${line}` in `scanEnv`), which failed on the `problems` sink
 * and on nothing else, which is exactly why the other sinks are in the same
 * `it`.
 *
 * The rest is the fail-closed half: an undecided key starts unticked, and the
 * hard guards are re-applied to the reader's ticks rather than trusted to
 * have been shown greyed out.
 *
 * See scripts/gjd-remote-envpolicy.ts and
 * docs/plans/260902h-gjd-remote-works-from-whichever-repo-you-are-in.md.
 */
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ALLOWLIST, FORBIDDEN_NAMES } from "../scripts/gjd-remote-env.js";
import {
  applyGuards,
  type ChecklistInput,
  type ChecklistItem,
  type Guards,
  defaultConfigHome,
  type EnvPlan,
  type EnvPlanDeps,
  EnvPolicyError,
  extractEnvKeyNames,
  pushEnvPlan,
  type SavedPolicy,
  planChecklist,
  policyPath,
  readPolicy,
  selectableNames,
  serialisePolicy,
  writePolicy,
} from "../scripts/gjd-remote-envpolicy.js";

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(path.join(tmpdir(), "gjd-envpolicy-"));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** The one thing the CLI supplies that this module refuses to compute itself. */
const allLocal = (): "ok" => "ok";

function checklistInput(over: Partial<ChecklistInput> = {}): ChecklistInput {
  const base: ChecklistInput = {
    names: [],
    approved: undefined,
    reviewed: undefined,
    savedAt: undefined,
    forbiddenNames: new Set(FORBIDDEN_NAMES),
    valueGuard: allLocal,
  };
  return { ...base, ...over };
}

/** The guards out of a checklist input, so a test hands `applyGuards` the SAME
 *  pair `planChecklist` was given. Passing a different pair is a legitimate
 *  thing to do — see the test that does it on purpose — but it must be done on
 *  purpose. */
function guardsFrom(input: ChecklistInput): Guards {
  return { forbiddenNames: input.forbiddenNames, valueGuard: input.valueGuard };
}

// --------------------------------------------------------- the one that matters

describe("no value reaches any sink", () => {
  it("keeps every sentinel out of names, problems, the rows, the file and every error", () => {
    /* One sentinel per line, all distinct, so a leak names the line it came
       from. Deliberately awkward input: a duplicate, a line that is not a
       KEY=value at all, an unclosed quote that swallows what follows, and a
       multi-line quoted value with something key-shaped inside it — every one
       of those is a path through `scanEnv` that could put file content into a
       message. */
    const sentinels = Array.from({ length: 9 }, (_, i) => `SENTINEL_VALUE_7f3a${i}${"z".repeat(4)}`);
    const text = [
      `# ${sentinels[0]}`,
      `LOCAL_PORT=${sentinels[1]}`,
      `export SHARED_KEY=${sentinels[2]}`,
      `SIGNING_SECRET="${sentinels[3]}"`,
      `${sentinels[4]}`,
      `LOCAL_PORT=${sentinels[5]}`,
      `PEM_BLOCK="-----BEGIN KEY-----`,
      `${sentinels[6]}`,
      `-----END KEY-----"`,
      `DANGLING='${sentinels[7]}`,
      `TRAILING=${sentinels[8]}`,
    ].join("\n");

    const forbidden = (haystack: string, where: string) => {
      for (const s of sentinels) expect(haystack, `${where} leaked ${s}`).not.toContain(s);
    };

    // Sink 1 and 2: the extracted names, and what the parse had to overlook.
    const { names, problems } = extractEnvKeyNames(text);
    expect(names).toEqual([
      "LOCAL_PORT",
      "SHARED_KEY",
      "SIGNING_SECRET",
      "PEM_BLOCK",
      "DANGLING",
    ]);
    forbidden(JSON.stringify(names), "names");
    forbidden(JSON.stringify(problems), "problems");
    // The problems are real, so this is not a vacuous pass.
    expect(problems.length).toBeGreaterThanOrEqual(3);

    // Sink 3: the rows a reader would see.
    const rowsInput = checklistInput({
      names,
      approved: new Set(["LOCAL_PORT"]),
      valueGuard: (n) => (n === "SIGNING_SECRET" ? "not-local" : "ok"),
    });
    const items = planChecklist(rowsInput);
    forbidden(JSON.stringify(items), "the checklist");
    forbidden(JSON.stringify(applyGuards(names, items, guardsFrom(rowsInput))), "the guard outcome");

    // Sink 4: the file that gets written, through the real writer.
    const home = tempDir();
    const file = policyPath("gregdetre/hellozenno", home);
    writePolicy(file, { repo: "gregdetre/hellozenno", approved: names, reviewed: names }, new Date(0));
    forbidden(readFileSync(file, "utf8"), "the saved policy");
    forbidden(JSON.stringify(readPolicy(file, "gregdetre/hellozenno")), "the policy read back");

    // Sink 5: every error any of this can throw, on malformed input.
    const thrown: string[] = [];
    const capture = (fn: () => unknown) => {
      try {
        fn();
      } catch (err) {
        thrown.push(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
      }
    };
    capture(() => extractEnvKeyNames(`${text}\n${"=".repeat(3)}${sentinels[0]}`));
    capture(() => serialisePolicy({ repo: "gregdetre/hellozenno", approved: ["not a name"], reviewed: ["not a name"] }, new Date(0)));
    capture(() => policyPath("unknown", home));
    // `extractEnvKeyNames` reports rather than throwing, and is here so a future
    // version of it that DOES throw is covered.
    expect(thrown.length).toBe(2);
    forbidden(thrown.join("\n"), "the thrown errors");
  });
});

// ------------------------------------------------------------- part 1: names

describe("extractEnvKeyNames", () => {
  it("gives the names in file order", () => {
    const { names } = extractEnvKeyNames("B=1\nA=2\nC=3\n");
    expect(names).toEqual(["B", "A", "C"]);
  });

  it("de-duplicates a repeated key and says it was repeated, by line number", () => {
    const { names, problems } = extractEnvKeyNames("A=1\nB=2\nA=3\n");
    expect(names).toEqual(["A", "B"]);
    expect(problems).toEqual(["line 3: A is set more than once — only the last value would be sent"]);
  });

  it("names a malformed line by its number and nothing else", () => {
    const { problems } = extractEnvKeyNames("A=1\nthis is not a setting\n");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("line 2");
    expect(problems[0]).not.toContain("this is not a setting");
  });
});

// -------------------------------------------------------- part 2: the checklist

describe("planChecklist", () => {
  const names = ["LOCAL_PORT", "PROVIDER_KEY", "SESSION_SECRET", "MYSTERY", FORBIDDEN_NAMES[0] ?? ""];

  it("ticks only what a person approved before", () => {
    const items = planChecklist(checklistInput({ names, approved: new Set(["SESSION_SECRET"]) }));
    expect(items.filter((i) => i.checked).map((i) => i.name)).toEqual(["SESSION_SECRET"]);
  });

  it("ticks nothing at all for a repo nobody has answered for", () => {
    const items = planChecklist(checklistInput({ names }));
    expect(items.some((i) => i.checked)).toBe(false);
    expect(items[0]?.description).toBe("not sent before");
  });

  it("marks a key the saved policy has never approved as new", () => {
    const items = planChecklist(checklistInput({ names, approved: new Set(["LOCAL_PORT"]) }));
    expect(items.find((i) => i.name === "LOCAL_PORT")?.new).toBe(false);
    expect(items.find((i) => i.name === "MYSTERY")?.new).toBe(true);
  });

  it("disables a forbidden name and says why, even if it was approved before", () => {
    const items = planChecklist(checklistInput({ names, approved: new Set(names) }));
    const row = items.find((i) => i.name === FORBIDDEN_NAMES[0]);
    expect(row?.disabled).toBe(true);
    expect(row?.checked).toBe(false);
    expect(row?.description).toContain("never sent");
  });

  it("disables a key whose value the guard says is not local, even if it was approved before", () => {
    const items = planChecklist(
      checklistInput({
        names,
        approved: new Set(names),
        valueGuard: (n) => (n === "LOCAL_PORT" ? "not-local" : "ok"),
      }),
    );
    const row = items.find((i) => i.name === "LOCAL_PORT");
    expect(row?.disabled).toBe(true);
    expect(row?.checked).toBe(false);
  });

  it("offers only eligible rows to a select-all", () => {
    const items = planChecklist(
      checklistInput({ names, valueGuard: (n) => (n === "MYSTERY" ? "not-local" : "ok") }),
    );
    expect(selectableNames(items)).toEqual(["LOCAL_PORT", "PROVIDER_KEY", "SESSION_SECRET"]);
  });
});

describe("applyGuards re-applies after the reader has chosen", () => {
  const names = ["LOCAL_PORT", "DATABASE_URL", FORBIDDEN_NAMES[0] ?? ""];
  const input = checklistInput({ names, valueGuard: (n) => (n === "DATABASE_URL" ? "not-local" : "ok") });
  const guards = guardsFrom(input);
  const items = planChecklist(input);

  it("refuses a forbidden name the reader ticked anyway", () => {
    const got = applyGuards(names, items, guards);
    expect(got.send).toEqual(["LOCAL_PORT"]);
    expect(got.refused.map((r) => r.name)).toEqual([FORBIDDEN_NAMES[0], "DATABASE_URL"].sort());
  });

  it("refuses a name that is not on the checklist at all", () => {
    const got = applyGuards(["LOCAL_PORT", "SNEAKED_IN"], items, guards);
    expect(got.send).toEqual(["LOCAL_PORT"]);
    expect(got.refused).toEqual([{ name: "SNEAKED_IN", why: "not on the checklist for this repo" }]);
  });

  it("a select-all can never produce a disabled name", () => {
    expect(applyGuards(selectableNames(items), items, guards).refused).toEqual([]);
  });

  it("sends in checklist order however the ticks arrived, and once each", () => {
    expect(applyGuards(["LOCAL_PORT", "LOCAL_PORT"], items, guards).send).toEqual(["LOCAL_PORT"]);
  });

  /**
   * **The guards are run here, not read off the row** — GPT Sol's Stage 3
   * finding 5.
   *
   * `item.disabled` is `planChecklist`'s answer, so a check that reads it is
   * checking the first application's homework: a bug that produced a wrong
   * `disabled` would be honoured by the very function meant to catch it. The
   * rows below are handed in with `disabled: false` and an innocent description
   * — as if the drawing step had got it wrong, or had never run — and the
   * predicates must still refuse them.
   */
  it("refuses a row the checklist wrongly marked as fine", () => {
    const lying: ChecklistItem[] = names.map((name) => ({
      name,
      checked: true,
      disabled: false,
      description: "nothing to see here",
      new: true,
    }));
    const got = applyGuards(names, lying, guards);
    expect(got.send).toEqual(["LOCAL_PORT"]);
    expect(got.refused.map((r) => r.name)).toEqual([FORBIDDEN_NAMES[0], "DATABASE_URL"].sort());
    // And the reason given is the guard's own, not the row's fiction.
    expect(got.refused.map((r) => r.why).join(" ")).not.toContain("nothing to see here");
  });

  /**
   * **Two rows for one name is a stop, not a resolution.**
   *
   * Before this, the disabled row decided the refusal and the enabled row
   * decided the send, so `DATABASE_URL` came back in `refused` AND in `send` —
   * the CLI printed a red cross for a key it was in the middle of sending. There
   * is no correct choice between the two rows; the checklist that has both is
   * the thing that is broken.
   */
  it("throws on a duplicated name rather than both refusing and sending it", () => {
    const doubled = [...items, ...items.filter((i) => i.name === "DATABASE_URL")];
    expect(() => applyGuards(["DATABASE_URL"], doubled, guards)).toThrow(EnvPolicyError);
    expect(() => applyGuards(["DATABASE_URL"], doubled, guards)).toThrow("two rows for 'DATABASE_URL'");
  });

  it("throws even when the duplicate is harmless and nothing was selected", () => {
    // The bug is the checklist, not the tick. Refusing only when the duplicate
    // happens to have been selected would leave it there for the next run.
    const doubled = [...items, ...items.filter((i) => i.name === "LOCAL_PORT")];
    expect(() => applyGuards([], doubled, guards)).toThrow(EnvPolicyError);
  });
});

describe("the forbidden list and the Spideryarn allowlist agree", () => {
  it("never allows a name it also forbids", () => {
    for (const name of FORBIDDEN_NAMES) expect(ALLOWLIST).not.toContain(name);
  });
});

// ------------------------------------------------------ part 3: the saved policy

describe("policyPath", () => {
  it("puts one file per repo under the tool's own config directory", () => {
    expect(policyPath("gregdetre/hellozenno", "/tmp/cfg")).toBe(
      "/tmp/cfg/gjd-remote/repos/gregdetre--hellozenno.toml",
    );
  });

  it("refuses a slug that is not a repo, so nothing can climb out of the directory", () => {
    for (const bad of ["unknown", "../../etc", "nope", "a/b/c", ".."]) {
      expect(() => policyPath(bad, "/tmp/cfg"), bad).toThrow(EnvPolicyError);
    }
  });

  it("follows XDG_CONFIG_HOME when it is set", () => {
    const before = process.env.XDG_CONFIG_HOME;
    process.env.XDG_CONFIG_HOME = "/tmp/xdg";
    try {
      expect(defaultConfigHome()).toBe("/tmp/xdg");
    } finally {
      if (before === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = before;
    }
  });
});

describe("writePolicy", () => {
  const repo = "gregdetre/hellozenno";
  const when = new Date("2026-09-02T11:22:33.000Z");

  it("writes 0600 into a 0700 directory and reads back what it wrote", () => {
    const home = tempDir();
    const file = policyPath(repo, home);
    writePolicy(file, { repo, approved: ["BETA", "ALPHA"], reviewed: ["BETA", "ALPHA", "GAMMA"] }, when);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
    const got = readPolicy(file, repo);
    expect(got).toEqual({
      kind: "policy",
      repo,
      approved: ["ALPHA", "BETA"],
      reviewed: ["ALPHA", "BETA", "GAMMA"],
      savedAt: "2026-09-02T11:22:33.000Z",
    });
  });

  it("tightens an existing 0644 file rather than inheriting its permissions", () => {
    const home = tempDir();
    const file = policyPath(repo, home);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "repo = \"x\"\n");
    chmodSync(file, 0o644);
    writePolicy(file, { repo, approved: ["ALPHA"], reviewed: ["ALPHA"] }, when);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("refuses a symbolic link at the path", () => {
    const home = tempDir();
    const file = policyPath(repo, home);
    mkdirSync(path.dirname(file), { recursive: true });
    const elsewhere = path.join(home, "elsewhere.toml");
    writeFileSync(elsewhere, "");
    symlinkSync(elsewhere, file);
    expect(() => writePolicy(file, { repo, approved: ["ALPHA"], reviewed: ["ALPHA"] }, when)).toThrow(/symbolic link/);
    expect(readFileSync(elsewhere, "utf8")).toBe("");
  });

  it("says so when what landed is not what was written", () => {
    const home = tempDir();
    const file = policyPath(repo, home);
    expect(() =>
      writePolicy(file, { repo, approved: ["ALPHA"], reviewed: ["ALPHA"] }, when, {
        write: (tempFile) => writeFileSync(tempFile, "repo = \"someone/else\"\n", { mode: 0o600 }),
      }),
    ).toThrow(/does not contain what was just written/);
  });

  it("leaves no temp file behind when the write throws", () => {
    const home = tempDir();
    const file = policyPath(repo, home);
    expect(() =>
      writePolicy(file, { repo, approved: ["ALPHA"], reviewed: ["ALPHA"] }, when, {
        write: (tempFile) => {
          writeFileSync(tempFile, "half", { mode: 0o600 });
          throw new Error("disk went away");
        },
      }),
    ).toThrow(/disk went away/);
    expect(readdirSync(path.dirname(file))).toEqual([]);
  });

  it("refuses a name that is not a variable name", () => {
    expect(() => serialisePolicy({ repo, approved: ["not a name"], reviewed: ["not a name"] }, when)).toThrow(EnvPolicyError);
  });
});

describe("readPolicy is strict", () => {
  const repo = "gregdetre/hellozenno";
  function write(text: string): string {
    const home = tempDir();
    const file = policyPath(repo, home);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
  }

  it("says absent when there is no file, which is not the same as approving nothing", () => {
    expect(readPolicy(policyPath(repo, tempDir()), repo)).toEqual({ kind: "absent" });
  });

  it.each([
    ["an unknown key", 'repo = "gregdetre/hellozenno"\nsaved_at = 2026-09-02T00:00:00Z\napproved = []\nsetpu = 1\n'],
    ["no repo", "saved_at = 2026-09-02T00:00:00Z\napproved = []\n"],
    ["no approved list", 'repo = "gregdetre/hellozenno"\nsaved_at = 2026-09-02T00:00:00Z\n'],
    ["no timestamp", 'repo = "gregdetre/hellozenno"\napproved = []\n'],
    ["a non-name entry", 'repo = "gregdetre/hellozenno"\nsaved_at = 2026-09-02T00:00:00Z\napproved = ["not a name"]\n'],
    ["a duplicate entry", 'repo = "gregdetre/hellozenno"\nsaved_at = 2026-09-02T00:00:00Z\napproved = ["A", "A"]\n'],
    ["broken TOML", "approved = [\n"],
  ])("refuses %s", (_label, text) => {
    expect(readPolicy(write(text), repo).kind).toBe("error");
  });

  it("refuses a file that belongs to another repo", () => {
    const file = write('repo = "gregdetre/other"\nsaved_at = 2026-09-02T00:00:00Z\napproved = []\n');
    const got = readPolicy(file, repo);
    expect(got.kind).toBe("error");
    if (got.kind !== "error") return;
    expect(got.why).toContain("gregdetre/other");
  });

  /**
   * **A file with no `reviewed` list is one written before that list existed.**
   *
   * The migration is `reviewed = approved`, which is the only reading that
   * cannot change an answer: everything in the old file was a yes.
   */
  it("reads a policy written before 'reviewed' existed as having decided its approvals", () => {
    const file = write(
      'repo = "gregdetre/hellozenno"\nsaved_at = 2026-09-02T00:00:00Z\napproved = ["ALPHA", "BETA"]\n',
    );
    expect(readPolicy(file, repo)).toEqual({
      kind: "policy",
      repo,
      approved: ["ALPHA", "BETA"],
      reviewed: ["ALPHA", "BETA"],
      savedAt: "2026-09-02T00:00:00.000Z",
    });
  });

  it("refuses a file that approves a name it does not record as decided", () => {
    const file = write(
      'repo = "gregdetre/hellozenno"\nsaved_at = 2026-09-02T00:00:00Z\napproved = ["ALPHA"]\nreviewed = ["BETA"]\n',
    );
    const got = readPolicy(file, repo);
    expect(got.kind).toBe("error");
    if (got.kind !== "error") return;
    expect(got.why).toContain("ALPHA");
  });

  it("refuses a 'reviewed' list that is not a list of names", () => {
    const file = write(
      'repo = "gregdetre/hellozenno"\nsaved_at = 2026-09-02T00:00:00Z\napproved = []\nreviewed = ["not a name"]\n',
    );
    expect(readPolicy(file, repo).kind).toBe("error");
  });
});

/**
 * **What the policy remembers, and the half of it that used to be forgotten.**
 *
 * GPT Sol's Stage 4 finding 1: the file held approvals only, so "I looked at
 * this key and said no" and "I have never seen this key" were the same state.
 * Every run showed a refused key as if it were new.
 *
 * These are the whole of the fix, one test each: the decision survives, the
 * invariant is enforced at both ends, and an old
 * file still reads (above).
 */
describe("a decision the reader has already made", () => {
  const savedAt = "2026-09-02T11:22:33.000Z";
  const names = ["LOCAL_PORT", "SESSION_SECRET"];

  function rows(over: Partial<ChecklistInput> = {}): Map<string, ChecklistItem> {
    const items = planChecklist(
      checklistInput({
        names,
        approved: new Set(["LOCAL_PORT"]),
        reviewed: new Set(names),
        savedAt,
        ...over,
      }),
    );
    return new Map(items.map((i) => [i.name, i]));
  }

  it("stays unticked next time, and says when that was decided", () => {
    const row = rows().get("SESSION_SECRET");
    expect(row?.checked).toBe(false);
    expect(row?.description).toContain("you unticked this on 2026-09-02");
  });

  it("stays ticked next time", () => {
    expect(rows().get("LOCAL_PORT")?.checked).toBe(true);
  });

  it("starts a key nobody has decided about unticked", () => {
    const row = rows({ names: [...names, "NEW_KEY"] }).get("NEW_KEY");
    expect(row?.checked).toBe(false);
    expect(row?.description).toBe("not sent before");
  });

  it("is still refused by the hard guards, decision or no decision", () => {
    const forbidden = FORBIDDEN_NAMES[0] ?? "";
    const row = rows({
      names: [...names, forbidden],
      approved: new Set(["LOCAL_PORT", forbidden]),
      reviewed: new Set([...names, forbidden]),
    }).get(forbidden);
    expect(row?.disabled).toBe(true);
    expect(row?.checked).toBe(false);
  });

  it("will not be written down as approved without being written down as decided", () => {
    expect(() =>
      serialisePolicy({ repo: "gregdetre/hellozenno", approved: ["ALPHA"], reviewed: ["BETA"] }, new Date(0)),
    ).toThrow(/ALPHA/);
  });
});

// ------------------------------------------------------ part 4: the whole plan

/**
 * **`pushEnvPlan` is `push-env` minus the ssh**, and this is where the value-leak
 * property is finally checked end to end.
 *
 * The old transport test asserted that `sk-or-`, `postgres://` and `hunter2` were
 * absent from the wire — and none of the three was ever in its inputs, so it was
 * three assertions about nothing (GPT Sol's Stage 4 finding 2). The test below
 * puts a distinct sentinel in every VALUE of a real `.env.local`, runs the whole
 * decision, and asserts that
 * the only place any of them comes out is the payload for the box.
 *
 * Watched going red by appending the value to the row description in
 * `planChecklist`: it failed on the rows sink, the `say` sink and the prompt
 * sink at once, and on nothing else — which is why they are all in one `it`.
 */
describe("pushEnvPlan", () => {
  const slug = "gregdetre/hellozenno";
  const FORBIDDEN = FORBIDDEN_NAMES[0] ?? "HETZNER_CLOUD_API_TOKEN";
  /** Selectable: the first three. Blocked: the hosted database URL by its value,
   *  and the infrastructure token by its name. */
  const ELIGIBLE = ["LOCAL_PORT", "OPENAI_API_KEY", "DATABASE_URL"];
  const ALL_NAMES = [...ELIGIBLE, "DATABASE_URL_PROD", FORBIDDEN];
  const S = {
    port: "SENTINEL_VALUE_alpha11",
    key: "SENTINEL_VALUE_bravo22",
    localDb: "SENTINEL_VALUE_charlie33",
    prodDb: "SENTINEL_VALUE_delta44",
    token: "SENTINEL_VALUE_echo55",
  };
  const ENV = [
    `LOCAL_PORT=${S.port}`,
    `OPENAI_API_KEY=${S.key}`,
    `DATABASE_URL=postgres://u:${S.localDb}@127.0.0.1:5432/x`,
    `DATABASE_URL_PROD=postgres://u:${S.prodDb}@db.example.com:5432/x`,
    `${FORBIDDEN}=${S.token}`,
    "",
  ].join("\n");

  type Run = {
    plan: EnvPlan;
    /** What each injected callback was handed, and everything printed. */
    offered: ChecklistItem[][];
    confirmed: string[][];
    said: string[];
    printed: string;
  };

  /** One whole plan, wired the way the CLI wires it. By default the reader ticks
   *  every row they may. */
  async function runPlan(over: {
    text?: string;
    saved?: SavedPolicy;
    flags?: Partial<EnvPlanDeps["flags"]>;
    choose?: (items: readonly ChecklistItem[]) => Promise<readonly string[]>;
    confirm?: boolean;
  } = {}): Promise<Run> {
    const offered: ChecklistItem[][] = [];
    const confirmed: string[][] = [];
    const said: string[] = [];
    const printed: string[] = [];
    const spies = (["log", "warn", "error"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void printed.push(a.join(" "))),
    );
    try {
      const plan = await pushEnvPlan({
        text: over.text ?? ENV,
        local: "/tmp/fixture/.env.local",
        slug,
        saved: over.saved ?? { kind: "absent" },
        flags: { all: false, none: false, save: false, yes: false, ...over.flags },
        choose: async (items) => {
          offered.push([...items]);
          return over.choose === undefined
            ? selectableNames(items)
            : over.choose(items);
        },
        confirm: async (names) => {
          confirmed.push([...names]);
          return over.confirm ?? true;
        },
        say: (line) => void said.push(line),
      });
      return {
        plan,
        offered,
        confirmed,
        said,
        printed: printed.join("\n"),
      };
    } finally {
      for (const s of spies) s.mockRestore();
    }
  }

  it("lets a value out into the payload for the box and into nothing else", async () => {
    const run = await runPlan();
    const policyFile = policyPath(slug, tempDir());
    expect(run.plan.policyToSave).toBeDefined();
    if (run.plan.policyToSave !== undefined) writePolicy(policyFile, run.plan.policyToSave, new Date(0));

    /* Every sink a value would have to come out of to have escaped: the rows
       the prompt drew, the names the confirmation named, every
       line printed on either stream, and the file left on disk. */
    const sinks: [string, string][] = [
      ["the checklist rows", JSON.stringify(run.offered)],
      ["the confirmation", JSON.stringify(run.confirmed)],
      ["what the plan printed", run.said.join("\n")],
      ["what anything else printed", run.printed],
      ["the saved policy", readFileSync(policyFile, "utf8")],
      ["the plan's own answer", JSON.stringify({ ...run.plan, payload: undefined })],
    ];
    for (const [where, haystack] of sinks) {
      for (const sentinel of Object.values(S)) {
        expect(haystack, `${where} leaked ${sentinel}`).not.toContain(sentinel);
      }
    }

    /* And the anti-vacuous half: the three eligible values ARE in the payload,
       so the sentinels above are strings this test really did put in. */
    const payload = run.plan.payload?.text ?? "";
    expect(payload).toContain(S.port);
    expect(payload).toContain(S.key);
    expect(payload).toContain(S.localDb);
    /* The two blocked ones are nowhere, the payload included. */
    expect(payload).not.toContain(S.prodDb);
    expect(payload).not.toContain(S.token);
    expect(run.plan.send).toEqual(ELIGIBLE);
  });

  it("greys out the two hard guards rather than offering them", async () => {
    const run = await runPlan();
    const rows = run.offered[0] ?? [];
    expect(rows.filter((r) => r.disabled).map((r) => r.name)).toEqual([FORBIDDEN, "DATABASE_URL_PROD"].sort((a, b) => ALL_NAMES.indexOf(a) - ALL_NAMES.indexOf(b)));
    expect(selectableNames(rows)).toEqual(ELIGIBLE);
  });

  it("sends nothing and saves nothing when the confirmation is declined", async () => {
    const run = await runPlan({ confirm: false });
    expect(run.plan.send).toEqual([]);
    expect(run.plan.payload).toBeUndefined();
    expect(run.plan.policyToSave).toBeUndefined();
  });

  /**
   * **`--none --save` is a real answer, and the next run must believe it.**
   *
   * This is GPT Sol's finding 1 end to end: the first run records "no" for every
   * eligible key, and the second must not pre-tick anything. Under the bug the policy read `approved = []`, which is
   * indistinguishable from a repo nobody has ever answered for.
   */
  it("remembers a --none --save", async () => {
    const first = await runPlan({ flags: { none: true, save: true } });
    expect(first.plan.send).toEqual([]);
    expect(first.plan.payload).toBeUndefined();
    expect(first.plan.policyToSave).toEqual({ repo: slug, approved: [], reviewed: ELIGIBLE });

    // Round-tripped through the file rather than passed in memory, because the
    // file is what the next run actually reads.
    const file = policyPath(slug, tempDir());
    if (first.plan.policyToSave !== undefined) writePolicy(file, first.plan.policyToSave, new Date(0));
    const saved = readPolicy(file, slug);
    expect(saved.kind).toBe("policy");
    if (saved.kind !== "policy") return;

    const second = await runPlan({ saved });
    const rows = second.offered[0] ?? [];
    expect(rows.filter((r) => r.checked)).toEqual([]);
    expect(rows.find((r) => r.name === "LOCAL_PORT")?.description).toContain("you unticked this on 1970-01-01");
  });

  it("lists every key name under --none, without a value, a question or a change", async () => {
    // What a setup agent reads instead of the .env.local.
    const run = await runPlan({ flags: { none: true } });
    const said = run.said.join("\n");
    for (const name of ALL_NAMES) expect(said).toContain(name);
    for (const sentinel of Object.values(S)) expect(said).not.toContain(sentinel);
    expect(run.offered).toEqual([]);
    expect(run.confirmed).toEqual([]);
    expect(run.plan).toEqual({ send: [], payload: undefined, policyToSave: undefined });
  });

  it("sends nothing to a reader who ticks nothing on a first run", async () => {
    const run = await runPlan({ choose: async (items) => items.filter((i) => i.checked).map((i) => i.name) });
    expect(run.plan.send).toEqual([]);
    expect(run.plan.payload).toBeUndefined();
  });

  it("keeps the answer for a key that has since left the .env.local", async () => {
    const file = policyPath(slug, tempDir());
    writePolicy(file, { repo: slug, approved: ["GONE"], reviewed: ["GONE", "LOCAL_PORT"] }, new Date(0));
    const saved = readPolicy(file, slug);
    if (saved.kind !== "policy") throw new Error("the fixture policy did not read back");
    const run = await runPlan({ saved, flags: { all: true, yes: true } });
    // GONE was on no checklist, so nobody decided anything about it today.
    expect(run.plan.policyToSave?.approved).toContain("GONE");
    expect(run.plan.policyToSave?.reviewed).toContain("GONE");
    expect(run.plan.send).toEqual(ELIGIBLE);
  });

  it("refuses a file it would silently drop keys out of", async () => {
    await expect(runPlan({ text: "LOCAL_PORT=1\nthis is not a key=value line\n" })).rejects.toThrow(
      EnvPolicyError,
    );
  });

  it("refuses a file with no keys in it at all", async () => {
    await expect(runPlan({ text: "# nothing but a comment\n" })).rejects.toThrow(/nothing to send/);
  });
});
