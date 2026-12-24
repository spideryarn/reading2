/**
 * **The sweep's list: the app's unswept feedback, less what the Overseer's queue
 * covers.** The app's half is tests/feedback-unswept.test.ts, and the documents here
 * are made by the app's own code, so the two cannot drift apart unseen.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { type ListedAddendum, unsweptDocument, type UnsweptRow } from "../scripts/feedback-unswept.js";
import { feedbackCommand, type FeedbackDocument, queueEntries, type QueueEntry, renderFeedbackList } from "../tools/overseer/feedback-list.js";
import { EMPTY_VIEW, type IdeaItem, type QueueView } from "../tools/overseer/idea-queue.js";
import { git } from "./helpers/temporary-checkout.js";

const SINCE = new Date("2026-10-01T00:00:00Z");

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

function addendum(id: string, over: Partial<ListedAddendum> = {}): ListedAddendum {
  return {
    id,
    ownerId: "11111111-2222-3333-4444-555555555555",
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

/** What the app would print, as it arrives here. */
function printed(reports: UnsweptRow[], addenda: ListedAddendum[] | null = []): unknown {
  return JSON.parse(JSON.stringify(unsweptDocument({ reports, addenda }, [], "production", SINCE, () => false)));
}

function read(reports: UnsweptRow[], addenda: ListedAddendum[] | null = []): FeedbackDocument {
  const parsed = feedbackCommand(undefined).parse(printed(reports, addenda));
  if (!parsed.ok) throw new Error(parsed.why);
  return parsed.value;
}

const entry = (source: string, id = "qi-aaaaaaaa", dispatchedTo: string | null = null): QueueEntry => ({ id, source, dispatchedTo });
const listed = (lines: readonly string[]): string[] => lines.filter((line) => line.includes("--show")).map((line) => /spya-[a-z0-9]{6}/.exec(line)?.[0] ?? "");

describe("queueEntries", () => {
  const item = (source: string | null, text = "a report"): IdeaItem => ({ id: "qi-a", text, metadata: { source }, dispatchedTo: null }) as unknown as IdeaItem;
  const view = (items: IdeaItem[], settled: IdeaItem[] = [], problems: unknown[] = []): QueueView =>
    ({ ...EMPTY_VIEW, items, settled, problems }) as unknown as QueueView;

  it("reads sources from live and settled items, and never their free text", () => {
    const got = queueEntries({
      kind: "queue",
      path: "/q",
      view: view([item("spya-aaaaaa"), item(null, "mentions spya-eeeeee in passing")], [item("spya-bbbbbb")]),
    });
    expect(got.ok && got.entries.map((one) => one.source)).toEqual(["spya-aaaaaa", "spya-bbbbbb"]);
  });

  it("treats a queue nobody has written as no coverage", () => {
    expect(queueEntries({ kind: "never-written", path: "/q" })).toEqual({ ok: true, entries: [] });
  });

  it("refuses an unreadable queue, or one with problems, rather than reading it as empty", () => {
    expect(queueEntries({ kind: "unreadable", why: "lost", path: "/q" })).toMatchObject({ ok: false, why: expect.stringContaining("lost") });
    expect(queueEntries({ kind: "queue", path: "/q", view: view([], [], [{ line: 3, why: "unparseable" }]) }).ok).toBe(false);
  });
});

describe("the document", () => {
  it.each([
    ["another kind", { kind: "readiness-streak" }],
    ["a schema from the future", { schema: 2 }],
    ["no counts", { read: {} }],
    ["a report without its line", { reports: [{ id: "spya-aaaaaa", shared: false }] }],
    ["addenda left out, which is not the same as not deployed", { addenda: undefined }],
    ["an addendum without its report", { addenda: { read: 1, left: [{ id: "spya-aaaaaa", shared: false, about: "x", words: "y" }] } }],
  ])("is refused whole for %s", (_, over) => {
    expect(feedbackCommand(undefined).parse({ ...(printed([]) as object), ...over }).ok).toBe(false);
  });
});

describe("the list", () => {
  it("leaves out a report a queue source names as a whole word, and one it names as an addendum stays", () => {
    const reports = ["spya-aaaaaa", "spya-bbbbbb", "spya-cccccc", "spya-dddddd"].map((id) => row(id));
    const entries = [entry("SPIDERYARN-READING2-9P spya-aaaaaa"), entry("spya-bbbbbbb xspya-cccccc"), entry("addendum:spya-dddddd")];
    expect(listed(renderFeedbackList(read(reports), entries))).toEqual(["spya-bbbbbb", "spya-cccccc", "spya-dddddd"]);
  });

  it("lists a covered id two owners share, report or addendum", () => {
    const document = read([row("spya-aaaaaa", { idOccurrences: 2 })], [addendum("spya-bbbbbb", { idOccurrences: 2 })]);
    const lines = renderFeedbackList(document, [entry("spya-aaaaaa addendum:spya-bbbbbb")]);
    expect(lines.at(-1)).toBe("unswept: 1 report, 1 addendum (since 2026-10-01T00:00:00.000Z)");
  });

  it("covers an addendum only by its own prefix, even when its id is its report's", () => {
    const document = read([], [addendum("spya-saz0yw")]);
    expect(renderFeedbackList(document, [entry("spya-saz0yw")]).at(-1)).toContain("1 addendum");
    expect(renderFeedbackList(document, [entry("addendum:spya-saz0yw")]).at(-1)).toContain("0 addenda");
  });

  it("names the queue item covering an addendum's report, and the session it went to (F6)", () => {
    const line = (entries: QueueEntry[], over: Partial<ListedAddendum> = {}): string =>
      renderFeedbackList(read([], [addendum("spya-bbbbbb", over)]), entries).find((one) => one.startsWith("addendum ")) ?? "";
    expect(
      line([
        entry("SPIDERYARN-READING2-GP spya-saz0yw", "qi-7n9nyz3k", "fbsaz0yw-addendum"),
        /* Covering an addendum of the same id, not the parent: not a place to send it. */
        entry("addendum:spya-saz0yw", "qi-other000", "elsewhere"),
      ]),
    ).toBe(
      "addendum spya-bbbbbb  ·  2026-10-10T09:12:00.000Z  ·  to #541 spya-saz0yw  ·  report queued as qi-7n9nyz3k, dispatched to fbsaz0yw-addendum  ·  " +
        "words: npx tsx scripts/feedback-unswept.ts --show spya-saz0yw",
    );
    expect(line([])).toContain("report queued by no item");
    expect(line([entry("spya-saz0yw", "qi-q")])).toContain("report queued as qi-q, not dispatched");
    /* Two owners share the parent's id: the session could be another reader's. */
    const shared = line([entry("spya-saz0yw", "qi-other", "another-readers-session")], { reportIdOccurrences: 2 });
    expect(shared).toContain("report queued by no unambiguous item");
    expect(shared).not.toContain("another-readers-session");
  });

  it("says what was read, what was ignored, and that addenda are not deployed", () => {
    const lines = renderFeedbackList(read([row("spya-aaaaaa"), row("spya-bbbbbb", { ignoredAt: new Date() })], null), []);
    expect(lines[0]).toBe("Target: production");
    expect(lines[1]).toBe(
      "2 report(s) since 2026-10-01T00:00:00.000Z; 1 marked ignored by an admin on /admin/feedback and left out; 1 named by no note header and no queue item's source.",
    );
    expect(lines.slice(-2)).toEqual(["addenda: not deployed", "unswept: 1 report, addenda not deployed (since 2026-10-01T00:00:00.000Z)"]);
  });
});

describe("overseer-feedback.ts", () => {
  const ROOT = path.resolve(import.meta.dirname, "..");

  it("exits 2 with nothing on stdout when the queue cannot be read", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "feedback-queue-"));
    try {
      writeFileSync(path.join(dir, "queue.jsonl"), "not json\n");
      const ran = spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(ROOT, "scripts/overseer-feedback.ts")], {
        encoding: "utf8",
        /* No app: if the queue were let through, this would be the refusal instead. */
        env: { PATH: process.env["PATH"], HOME: dir, OVERSEER_QUEUE_DIR: dir, SPIDERYARN_APP_DIR: dir },
      });
      expect(ran.stderr).toContain("the Overseer's queue");
      expect([ran.status, ran.stdout]).toEqual([2, ""]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exits 2 with nothing on stdout when the app cannot answer", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "feedback-app-"));
    try {
      const ran = spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(ROOT, "scripts/overseer-feedback.ts")], {
        encoding: "utf8",
        env: { PATH: process.env["PATH"], HOME: dir, OVERSEER_QUEUE_DIR: dir, SPIDERYARN_APP_DIR: dir },
      });
      expect(ran.stderr).toContain("could not read the app's unswept feedback");
      expect([ran.status, ran.stdout]).toEqual([2, ""]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("leaves a receipt of the list it read, and none when it could not read one", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "feedback-receipt-"));
    try {
      const app = path.join(dir, "app");
      mkdirSync(path.join(app, "scripts"), { recursive: true });
      git(app, "init", "-q", "-b", "dev");
      git(app, "remote", "add", "origin", "git@github.com:spideryarn/reading2.git");
      git(app, "commit", "-q", "--allow-empty", "-m", "one");
      symlinkSync(path.join(ROOT, "node_modules"), path.join(app, "node_modules"));
      const receipt = path.join(dir, "receipt");
      const run = (appCode: string) => {
        writeFileSync(path.join(app, "scripts", "feedback-unswept.ts"), appCode);
        return spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(ROOT, "scripts/overseer-feedback.ts")], {
          encoding: "utf8",
          env: { PATH: process.env["PATH"], HOME: dir, OVERSEER_QUEUE_DIR: dir, SPIDERYARN_APP_DIR: app, OVERSEER_FEEDBACK_RECEIPT: receipt },
        });
      };
      expect(run('console.error("no database"); process.exitCode = 2').status).toBe(2);
      expect(existsSync(receipt)).toBe(false);
      const ran = run(`console.log(${JSON.stringify(JSON.stringify(printed([row("spya-aaaaaa")])))})`);
      expect(ran).toMatchObject({ status: 0, stderr: "" });
      expect(readFileSync(receipt, "utf8")).toBe(`${ran.stdout.trim().split("\n").at(-1)}\ncomplete\n`);
      expect(readdirSync(dir).filter((name) => name.startsWith("receipt"))).toEqual(["receipt"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
