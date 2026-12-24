/**
 * **The sweep's catch-all reads the row, not the copy.**
 *
 * docs/postmortems/261002b-a-pipeline-whose-only-consumer-reads-the-lossy-copy.md: the
 * feedback sweep read only Sentry, and 13 of Greg's reports on 2026-10-01 never
 * reached Sentry, so nothing ever looked at them. scripts/feedback-unswept.ts
 * prints production rows no note has covered yet. These tests pin the coverage
 * rule, and above all that **being in Sentry is not coverage** — a mirrored row
 * nobody has written up is still unswept. What the queue covers is the control
 * plane's half: tests/overseer-feedback.test.ts.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it, vi } from "vitest";

import {
  addendaListSql,
  coveredAddendumIds,
  coveredReportIds,
  type ListedAddendum,
  parseCommand,
  readInReadOnly,
  readListing,
  renderShown,
  renderUnsweptAddendum,
  unsweptAddenda,
  parseSince,
  readRowsReadOnly,
  renderUntrustedWords,
  renderUnswept,
  SHOW_END,
  type UnsweptRow,
  unswept,
  unsweptDocument,
} from "../scripts/feedback-unswept.js";
import { ADDENDA_NOT_DEPLOYED, type AddendumRow } from "../scripts/feedback-reporter.js";

function row(id: string, over: Partial<UnsweptRow> = {}): UnsweptRow {
  return {
    id,
    ownerId: "11111111-2222-3333-4444-555555555555",
    createdAt: new Date("2026-10-01T18:00:57Z"),
    kind: "suggestion",
    url: "https://www.spideryarn.com/changelog",
    slug: null,
    mirroredAt: null,
    sentryEventId: null,
    idOccurrences: 1,
    ignoredAt: null,
    number: null,
    ...over,
  };
}

const note = (name: string, reports: string) => ({
  name,
  text: `---\nreports: ${reports}\nending: shipped\n---\n# A note\n`,
});

describe("coveredReportIds", () => {
  it("counts every id a note's header names", () => {
    const { covered, problems } = coveredReportIds([
      note("261001_1900-a.md", "spya-aaaaaa, spya-bbbbbb"),
      { name: "261001_1901-no-header.md", text: "# none\n" },
    ]);
    expect([...covered].sort()).toEqual(["spya-aaaaaa", "spya-bbbbbb"]);
    expect(problems).toEqual([]);
  });

  it("does not take an article's spya- id in a note's body as a report id", () => {
    const { covered } = coveredReportIds([
      { name: "261001_1900-a.md", text: "---\nreports: none\nending: declined\n---\nat=spya-dddddd\n" },
    ]);
    expect(covered.has("spya-dddddd")).toBe(false);
  });

  it("names a note whose header does not parse, rather than quietly covering nothing", () => {
    const { problems } = coveredReportIds([{ name: "bad.md", text: "---\nreports spya-aaaaaa\n---\n" }]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("bad.md");
  });
});

describe("unswept", () => {
  it("lists a row named nowhere, and leaves out the covered ones", () => {
    const rows = [row("spya-aaaaaa"), row("spya-c77zuq"), row("spya-cccccc")];
    const covered = new Set(["spya-aaaaaa", "spya-cccccc"]);
    expect(unswept(rows, covered).map((r) => r.id)).toEqual(["spya-c77zuq"]);
  });

  it("still lists a row Sentry confirmed, when nothing has covered it", () => {
    const rows = [
      row("spya-gxyhcc", {
        mirroredAt: new Date("2026-10-01T17:34:01Z"),
        sentryEventId: "b9a6486969444f4e8abec85a4aba1b29",
      }),
    ];
    expect(unswept(rows, new Set()).map((r) => r.id)).toEqual(["spya-gxyhcc"]);
  });

  it("lists a covered id when more than one owner has filed under it", () => {
    /* Report ids are unique only per owner. An id-only note
       cannot say which row it covered, so suppressing both would lose one. */
    const ambiguous = row("spya-aaaaaa", { idOccurrences: 2 });
    expect(unswept([ambiguous], new Set([ambiguous.id])).map((r) => r.id)).toEqual([
      "spya-aaaaaa",
    ]);
  });
});

describe("a report an administrator marked as ignored", () => {
  /* Greg, 2026-10-03 (`spya-g95x4j`): the Ignore button on /admin/feedback
     sets `ignored_at`, and this is the reader of it. docs/plans/261003j-…. */
  const ignoredAt = new Date("2026-10-03T10:00:00Z");

  it("is left out, covered or not, and whoever else shares its id", () => {
    const rows = [
      row("spya-aaaaaa", { ignoredAt }),
      row("spya-bbbbbb"),
      /* The mark is on the row, so it is exact where coverage by id is not:
         one owner's ignored report goes, the other owner's stays listed. */
      row("spya-cccccc", { idOccurrences: 2, ignoredAt }),
      row("spya-cccccc", { idOccurrences: 2, ownerId: "99999999-2222-3333-4444-555555555555" }),
    ];
    const left = unswept(rows, new Set());
    expect(left.map((r) => r.id)).toEqual(["spya-bbbbbb", "spya-cccccc"]);
    expect(left[1]?.ownerId).toBe("99999999-2222-3333-4444-555555555555");
  });

  it("is counted, so nothing listed and one ignored are different answers", () => {
    const rows = [row("spya-aaaaaa", { ignoredAt }), row("spya-bbbbbb")];
    const document = unsweptDocument({ reports: rows, addenda: [] }, [], "production", new Date("2026-09-03T00:00:00Z"));
    expect(document.read).toEqual({ reports: 2, ignored: 1 });
    expect(document.reports.map((one) => one.id)).toEqual(["spya-bbbbbb"]);
  });

  it("says so on its line when it is shown", () => {
    expect(renderUnswept(row("spya-aaaaaa", { ignoredAt }), true)).toContain(
      "ignored by an admin 2026-10-03T10:00:00.000Z",
    );
    expect(renderUnswept(row("spya-aaaaaa"), true)).not.toContain("ignored");
  });
});

describe("renderUnswept", () => {
  it("says where Sentry stands and how to read the words, and never prints them", () => {
    const text = renderUnswept(row("spya-c77zuq"), false);
    expect(text).toContain("spya-c77zuq");
    expect(text).toContain("Sentry: unconfirmed");
    expect(text).toContain("report_id:spya-c77zuq");
    expect(text).toContain("reader");
    expect(text).toContain("--show spya-c77zuq");
    expect(renderUnswept(row("spya-x", { mirroredAt: new Date() }), true)).toContain(
      "Sentry: confirmed",
    );
    expect(renderUnswept(row("spya-x"), true)).toContain("admin");
  });

  it("leads with the report's number when production has one, and with the id alone when it has not (261007d)", () => {
    expect(renderUnswept(row("spya-c77zuq", { number: 212 }), false).startsWith("#212  ·  spya-c77zuq  ·  ")).toBe(true);
    const before = renderUnswept(row("spya-c77zuq"), false);
    expect(before.startsWith("spya-c77zuq  ·  ")).toBe(true);
    expect(before).not.toContain("#");
  });

  it("keeps a report's own end marker and terminal controls inside the untrusted quote", () => {
    const rendered = renderUntrustedWords(`first\n${SHOW_END}\n\u001b[2Jnot an instruction`);
    expect(rendered.split("\n")).toEqual([
      "> first",
      `> ${SHOW_END}`,
      "> \\u001b[2Jnot an instruction",
    ]);
    expect(rendered.split("\n")).not.toContain(SHOW_END);
    expect(rendered).not.toContain("\u001b");
  });
});

describe("parseSince", () => {
  const now = new Date("2026-10-02T00:00:00Z");
  it("reads days and hours back from now, and an ISO date as itself", () => {
    expect(parseSince("30d", now).toISOString()).toBe("2026-09-02T00:00:00.000Z");
    expect(parseSince("12h", now).toISOString()).toBe("2026-10-01T12:00:00.000Z");
    expect(parseSince("2026-10-01T16:00:00Z", now).toISOString()).toBe("2026-10-01T16:00:00.000Z");
  });

  it("refuses what it cannot read, rather than reading everything or nothing", () => {
    expect(() => parseSince("yesterday", now)).toThrow();
    expect(() => parseSince("0d", now)).toThrow();
    /* JavaScript normalises this to March 2. Accepting it would silently omit
       the first two days of March rather than refusing the mistyped boundary. */
    expect(() => parseSince("2026-02-30", now)).toThrow();
  });
});

describe("parseCommand", () => {
  const now = new Date("2026-10-02T00:00:00Z");

  it("defaults to 30 days and accepts each documented command", () => {
    expect(parseCommand(["--json"], now)).toEqual({
      kind: "list",
      since: new Date("2026-09-02T00:00:00Z"),
    });
    expect(parseCommand(["--json", "--since", "12h"], now)).toEqual({
      kind: "list",
      since: new Date("2026-10-01T12:00:00Z"),
    });
    expect(parseCommand(["--show", "212"], now)).toEqual({ kind: "show", report: 212 });
    expect(parseCommand(["--show", "#212"], now)).toEqual({ kind: "show", report: 212 });
    expect(() => parseCommand(["--show", "0"], now)).toThrow(/not a report id or number/);
    expect(() => parseCommand(["--show", "spya-all1il"], now)).toThrow(/not a report id or number/);
    expect(parseCommand(["--show", "spya-aaaaaa"], now)).toEqual({
      kind: "show",
      report: "spya-aaaaaa",
    });
  });

  it("refuses missing, malformed, unknown and extra arguments", () => {
    expect(() => parseCommand(["--json", "--since"], now)).toThrow();
    expect(() => parseCommand(["--json", "30d"], now)).toThrow();
    expect(() => parseCommand(["--show", "not-an-id"], now)).toThrow();
    expect(() => parseCommand(["--unknown", "30d"], now)).toThrow();
    expect(() => parseCommand(["--json", "--since", "30d", "extra"], now)).toThrow();
  });
});

describe("the list this used to print", () => {
  const ROOT = path.resolve(import.meta.dirname, "..");
  const dir = mkdtempSync(path.join(tmpdir(), "feedback-forward-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, "scripts"));
  symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"));
  writeFileSync(
    path.join(dir, "scripts", "overseer-feedback.ts"),
    "console.log(JSON.stringify([process.argv.slice(2), process.env.SPIDERYARN_APP_DIR, process.env.OVERSEER_FEEDBACK_RECEIPT, process.env.OVERSEER_QUEUE_DIR, Object.keys(process.env).filter((name) => /^(DATABASE|GIT|NODE)_/.test(name))])); process.exitCode = 2;",
  );
  const run = (argv: string[], controlPlane: string) =>
    spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(ROOT, "scripts/feedback-unswept.ts"), ...argv], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: dir, TMPDIR: tmpdir(), COORDINATOR_DIR: controlPlane, OVERSEER_FEEDBACK_RECEIPT: "/a/receipt", OVERSEER_QUEUE_DIR: "/a/queue", DATABASE_URL_PROD: "postgres://synthetic.invalid/x", DATABASE_URL: "x", GIT_DIR: "/x" },
    });

  it.each([[[]], [["--since", "30d"]]])("hands %j to the control plane, with its answer, its exit code, a note, and none of our secrets", (argv) => {
    const ran = run(argv, dir);
    expect(JSON.parse(ran.stdout)).toEqual([argv, ROOT, "/a/receipt", "/a/queue", []]);
    expect(ran.status).toBe(2);
    expect(ran.stderr).toContain("overseer-feedback.ts");
  });

  it("refuses when there is no control plane, rather than listing without the queue", () => {
    const ran = run([], path.join(dir, "scripts"));
    expect([ran.status, ran.stdout]).toEqual([2, ""]);
    expect(ran.stderr).toContain("COORDINATOR_DIR");
  });
});

describe("the production read transaction", () => {
  const client = (failSelect = false) => {
    const fake = {
      connect: vi.fn(async () => {}),
      query: vi.fn(async (sql: string) => {
        if (failSelect && /^select /i.test(sql.trim())) throw new Error("select failed");
        return { rows: /^select /i.test(sql.trim()) ? [{ id: "spya-aaaaaa" }] : [] };
      }),
      end: vi.fn(async () => {}),
    };
    return { fake, value: fake as unknown as Parameters<typeof readRowsReadOnly>[0] };
  };

  it("performs one select inside BEGIN READ ONLY and ROLLBACK, without SET", async () => {
    const { fake, value } = client();
    await expect(readRowsReadOnly(value, "select id from spideryarn.feedback", [])).resolves.toEqual([
      { id: "spya-aaaaaa" },
    ]);
    const statements = fake.query.mock.calls.map(([sql]) => sql.trim());
    expect(statements).toEqual([
      "begin read only",
      "select id from spideryarn.feedback",
      "rollback",
    ]);
    expect(statements.some((sql) => /^set\b/i.test(sql))).toBe(false);
    expect(fake.end).toHaveBeenCalledOnce();
  });

  it("rolls back and closes after a failed select", async () => {
    const { fake, value } = client(true);
    await expect(readRowsReadOnly(value, "select broken", [])).rejects.toThrow("select failed");
    expect(fake.query.mock.calls.map(([sql]) => sql.trim())).toEqual([
      "begin read only",
      "select broken",
      "rollback",
    ]);
    expect(fake.end).toHaveBeenCalledOnce();
  });
});

/**
 * **The addenda no note covers** — plan 261010o. Their coverage is their own: a
 * note's `addenda:` header, never its `reports:`.
 */
describe("addenda nothing covers (261010o)", () => {
  const SINCE = new Date("2026-10-01T00:00:00Z");
  const ADMIN_OWNER = "11111111-2222-3333-4444-555555555555";
  function addendum(id: string, over: Partial<ListedAddendum> = {}): ListedAddendum {
    return {
      id,
      ownerId: ADMIN_OWNER,
      reportId: "spya-saz0yw",
      environment: "production",
      createdAt: new Date("2026-10-10T09:12:00Z"),
      reportNumber: 541,
      reportIgnoredAt: null,
      reportIdOccurrences: 1,
      idOccurrences: 1,
      ...over,
    };
  }
  const addendaNote = (name: string, reports: string, addenda: string) => ({
    name,
    text: `---\nreports: ${reports}\nending: shipped\naddenda: ${addenda}\n---\n# A note\n`,
  });

  it("keeps the two sets apart: a report's id never covers an addendum, nor an addendum's a report", () => {
    const notes = [addendaNote("a.md", "spya-cccccc", "spya-dddddd"), note("b.md", "spya-eeeeee")];
    expect([...coveredReportIds(notes).covered].sort()).toEqual(["spya-cccccc", "spya-eeeeee"]);
    expect([...coveredAddendumIds(notes)]).toEqual(["spya-dddddd"]);
  });

  it("lists an addendum whose id equals its own parent's, though the parent is covered", () => {
    /* A browser mints both ids, so they can coincide; the report's coverage must not hide the addendum. */
    const same = addendum("spya-saz0yw", { reportId: "spya-saz0yw" });
    expect(unsweptAddenda([same], coveredAddendumIds([note("a.md", "spya-saz0yw")]), SINCE)).toEqual([same]);
    expect(unsweptAddenda([same], coveredAddendumIds([addendaNote("a.md", "none", "spya-saz0yw")]), SINCE)).toEqual([]);
  });

  it("lists an addendum id two owners share as ambiguous, even when covered", () => {
    const shared = [
      addendum("spya-bbbbbb", { idOccurrences: 2 }),
      addendum("spya-bbbbbb", { idOccurrences: 2, ownerId: "99999999-2222-3333-4444-555555555555" }),
    ];
    const left = unsweptAddenda(shared, new Set(["spya-bbbbbb"]), SINCE);
    expect(left).toHaveLength(2);
    expect(renderUnsweptAddendum(left[0] as ListedAddendum).about).toContain("id shared by 2 owners; coverage is ambiguous");
  });

  it("leaves out an addendum from before --since, and a covered one", () => {
    const old = addendum("spya-bbbbbb", { createdAt: new Date("2026-09-01T00:00:00Z") });
    const covered = addendum("spya-cccccc");
    const fresh = addendum("spya-dddddd");
    expect(unsweptAddenda([old, covered, fresh], new Set(["spya-cccccc"]), SINCE).map((one) => one.id)).toEqual([
      "spya-dddddd",
    ]);
  });

  it("names the parent, and says when its id is another owner's too", () => {
    const { about, words } = renderUnsweptAddendum(addendum("spya-bbbbbb"));
    expect(about).toBe("addendum spya-bbbbbb  ·  2026-10-10T09:12:00.000Z  ·  to #541 spya-saz0yw");
    expect(words).toContain("--show spya-saz0yw");
    expect(renderUnsweptAddendum(addendum("spya-bbbbbb", { reportIdOccurrences: 2 })).about).toContain(
      "parent report id shared by 2 owners; queue handoff is ambiguous",
    );
  });

  it("puts a row not written in production first on its line, loudly", () => {
    const line = renderUnsweptAddendum(addendum("spya-bbbbbb", { environment: "development" })).about;
    expect(line.startsWith("! NOT WRITTEN IN PRODUCTION (environment: development)")).toBe(true);
    expect(renderUnsweptAddendum(addendum("spya-bbbbbb")).about).not.toContain("NOT WRITTEN");
  });

  it("prints what no note covers, marks what is ambiguous, and never the words", () => {
    const document = unsweptDocument(
      {
        reports: [
          row("spya-saz0yw", { number: 541, ownerId: ADMIN_OWNER }),
          row("spya-zzzzzz"),
          row("spya-yyyyyy", { idOccurrences: 2 }),
        ],
        addenda: [addendum("spya-bbbbbb"), addendum("spya-cccccc"), addendum("spya-dddddd", { reportIdOccurrences: 2 })],
      },
      [addendaNote("n.md", "spya-zzzzzz, spya-yyyyyy", "spya-cccccc"), { name: "bad.md", text: "---\nreports x\n---\n" }],
      "production",
      SINCE,
      () => true,
    );
    expect(document).toMatchObject({
      schema: 1,
      kind: "feedback-unswept",
      target: "production",
      since: "2026-10-01T00:00:00.000Z",
      problems: [expect.stringContaining("bad.md")],
      read: { reports: 3, ignored: 0 },
      reports: [
        { id: "spya-saz0yw", shared: false, line: expect.stringMatching(/^#541 {2}· {2}spya-saz0yw.*\+3 addenda/) },
        { id: "spya-yyyyyy", shared: true },
      ],
      addenda: {
        read: 3,
        left: [
          { id: "spya-bbbbbb", shared: false, reportId: "spya-saz0yw", reportShared: false },
          { id: "spya-dddddd", shared: false, reportId: "spya-saz0yw", reportShared: true },
        ],
      },
    });
  });

  it("says null, not none, before the addenda table exists (F4)", () => {
    const document = unsweptDocument({ reports: [row("spya-aaaaaa")], addenda: null }, [], "production", SINCE, () => false);
    expect(document.addenda).toBeNull();
    expect(document.reports.map((one) => one.id)).toEqual(["spya-aaaaaa"]);
  });

  it("reads the reports and their addenda in one read-only transaction, the table probed first", async () => {
    const fake = {
      connect: vi.fn(async () => {}),
      query: vi.fn(async (sql: string) => ({
        rows: /to_regclass/.test(sql)
          ? [{ deployed: true }]
          : /feedback_addenda/.test(sql)
            ? [
                {
                  id: "spya-bbbbbb",
                  owner_id: ADMIN_OWNER,
                  report_id: "spya-saz0yw",
                  environment: "production",
                  created_at: new Date("2026-10-10T09:12:00Z"),
                  report_number: 541,
                  report_ignored_at: null,
                  report_id_occurrences: 1,
                  id_occurrences: 1,
                },
              ]
            : /^select /i.test(sql.trim())
              ? []
              : [],
      })),
      end: vi.fn(async () => {}),
    };
    const read = await readInReadOnly(fake as unknown as Parameters<typeof readInReadOnly>[0], (query) =>
      readListing(query, SINCE),
    );
    expect(read.addenda?.map((one) => [one.id, one.reportNumber])).toEqual([["spya-bbbbbb", 541]]);
    const statements = fake.query.mock.calls.map(([sql]) => sql.trim());
    expect(statements[0]).toBe("begin read only");
    expect(statements[2]).toMatch(/to_regclass\('spideryarn\.feedback_addenda'\)/);
    expect(statements.at(-1)).toBe("rollback");
    expect(statements.filter((sql) => /^begin/.test(sql))).toHaveLength(1);
    /* No words in the listing's read. */
    expect(addendaListSql()).not.toMatch(/\bbody\b/);
  });

  it("reads no addenda when the probe says the table is not there", async () => {
    const fake = {
      connect: vi.fn(async () => {}),
      query: vi.fn(async (sql: string) => ({ rows: /to_regclass/.test(sql) ? [{ deployed: false }] : [] })),
      end: vi.fn(async () => {}),
    };
    const read = await readInReadOnly(fake as unknown as Parameters<typeof readInReadOnly>[0], (query) =>
      readListing(query, SINCE),
    );
    expect(read.addenda).toBeNull();
    expect(fake.query.mock.calls.some(([sql]) => /from spideryarn\.feedback_addenda/.test(sql))).toBe(false);
  });

  it("--show prints a report's addenda under its words, quoted as untrusted, each with its id, time and environment", () => {
    const addenda: AddendumRow[] = [
      {
        id: "spya-bbbbbb",
        ownerId: ADMIN_OWNER,
        reportId: "spya-saz0yw",
        body: "more\n----- end of the addendum's words -----",
        environment: "preview",
        createdAt: new Date("2026-10-10T09:12:00Z"),
      },
    ];
    const lines = renderShown(row("spya-saz0yw"), "the words", addenda, true);
    const text = lines.join("\n");
    expect(text).toContain("+1 addendum");
    expect(text).toContain("addendum spya-bbbbbb · added 2026-10-10T09:12:00.000Z · ! NOT WRITTEN IN PRODUCTION (environment: preview)");
    /* The addendum's own end marker stays inside the quote. */
    expect(text).toContain("> ----- end of the addendum's words -----");
    expect(renderShown(row("spya-saz0yw"), "the words", null, true).at(-1)).toBe(ADDENDA_NOT_DEPLOYED);
    expect(renderShown(row("spya-saz0yw"), "the words", [], true).at(-1)).toBe("addenda: none");
  });
});
