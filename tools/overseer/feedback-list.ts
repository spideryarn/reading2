/**
 * **The feedback nothing covers: the app's half joined to the Overseer's queue.**
 *
 * The app owns its feedback database and its notes, and prints what no note covers
 * (`scripts/feedback-unswept.ts --json` there). This takes out what a queue item's
 * `source` names. `scripts/overseer-feedback.ts` runs it.
 */
import type { AppCommand } from "../fleet/app-command.js";
import type { QueueRead } from "./idea-queue.js";

export const FEEDBACK_SCHEMA = 1;

type Report = { id: string; shared: boolean; line: string };
type Addendum = { id: string; shared: boolean; reportId: string; reportShared: boolean; about: string; words: string };

/** The app's document. `shared` says two owners hold the id, so an id-only record covers neither. */
export type FeedbackDocument = {
  target: string;
  since: string;
  problems: string[];
  read: { reports: number; ignored: number };
  reports: Report[];
  /** Null when production has no table for them yet: not known, not none. */
  addenda: null | { read: number; left: Addendum[] };
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isId = (v: unknown): boolean => typeof v === "string" && /^spya-[a-z0-9]{6}$/.test(v);

const isReport = (v: unknown): v is Report => isRecord(v) && isId(v["id"]) && typeof v["shared"] === "boolean" && isText(v["line"]);
const isAddendum = (v: unknown): v is Addendum =>
  isRecord(v) &&
  isId(v["id"]) &&
  typeof v["shared"] === "boolean" &&
  isId(v["reportId"]) &&
  typeof v["reportShared"] === "boolean" &&
  isText(v["about"]) &&
  isText(v["words"]);

export function feedbackCommand(since: string | undefined): AppCommand<FeedbackDocument> {
  return {
    what: `the app's unswept feedback (feedback-unswept v${FEEDBACK_SCHEMA})`,
    script: "feedback-unswept.ts",
    args: ["--json", ...(since === undefined ? [] : ["--since", since])],
    // A production read over the network, by hand or from a sweep nobody is watching.
    timeoutMs: 120_000,
    maxBytes: 16 * 1024 * 1024,
    // It reads the database address from its own checkout's .env.prod; this is only which certificate to hold it to.
    env: ["PGSSLROOTCERT"],
    parse(raw) {
      const no = (why: string) => ({ ok: false, why }) as const;
      if (!isRecord(raw) || raw["kind"] !== "feedback-unswept") return no("it is not a feedback-unswept document");
      if (raw["schema"] !== FEEDBACK_SCHEMA) return no(`it is schema ${JSON.stringify(raw["schema"])} and this build reads ${FEEDBACK_SCHEMA}`);
      const { target, since: from, problems, read, reports, addenda } = raw;
      if (!isText(target) || !isText(from) || !Number.isFinite(Date.parse(from))) return no("its target or date is missing");
      if (!Array.isArray(problems) || !problems.every(isText)) return no("its problems are not sentences");
      if (!isRecord(read) || !isCount(read["reports"]) || !isCount(read["ignored"])) return no("its counts are missing");
      if (!Array.isArray(reports) || !reports.every(isReport)) return no("one of its reports is incomplete");
      if (addenda !== null && !(isRecord(addenda) && isCount(addenda["read"]) && Array.isArray(addenda["left"]) && addenda["left"].every(isAddendum))) {
        return no("one of its addenda is incomplete");
      }
      return { ok: true, value: raw as unknown as FeedbackDocument };
    },
  };
}

/**
 * **How a queue item's `source` names an addendum**: `addendum:spya-xxxxxx`, and
 * only so (plan 261010o, F2). The prefix keeps the two coverage sets apart, so an
 * addendum whose id happens to equal some report's cannot cover that report, and a
 * bare id never covers an addendum.
 */
export const ADDENDUM_SOURCE_PREFIX = "addendum:";

/** Every report or addendum id a source names, as whole words. */
function sourceMentions(source: string): { id: string; addendum: boolean }[] {
  return [...source.matchAll(/(?:^|[^a-z0-9])(spya-[a-z0-9]{6})(?![a-z0-9])/g)].map((match) => {
    const id = match[1] as string;
    const at = match.index + match[0].length - id.length;
    return { id, addendum: source.slice(0, at).endsWith(ADDENDUM_SOURCE_PREFIX) };
  });
}

/** A queue item as the list needs it: which, what it names, and the session it went to. */
export type QueueEntry = { id: string; source: string; dispatchedTo: string | null };

/**
 * Every queue item with a `source`, live and settled: a dispatched or finished
 * entry still covers its report. **Never its free text**, which can mention a
 * report in passing without being its entry.
 *
 * An unreadable queue, or one with problems, is a refusal and never empty: a queue
 * two items short would list reports already being worked on, and the sweep would
 * queue them twice. A queue never written is genuinely empty.
 */
export function queueEntries(read: QueueRead): { ok: true; entries: QueueEntry[] } | { ok: false; why: string } {
  if (read.kind === "never-written") return { ok: true, entries: [] };
  if (read.kind === "unreadable") return { ok: false, why: `the Overseer's queue cannot be read: ${read.why}` };
  if (read.view.problems.length > 0) {
    return {
      ok: false,
      why: `the Overseer's queue has ${read.view.problems.length} problem(s), so it may be missing items; fix it before trusting this list`,
    };
  }
  return {
    ok: true,
    entries: [...read.view.items, ...read.view.settled].flatMap((item) =>
      item.metadata.source === null ? [] : [{ id: item.id, source: item.metadata.source, dispatchedTo: item.dispatchedTo }],
    ),
  };
}

const covering = (entries: readonly QueueEntry[], id: string, addendum: boolean): QueueEntry[] =>
  entries.filter((entry) => sourceMentions(entry.source).some((mention) => mention.addendum === addendum && mention.id === id));

/** An id two owners share is listed whatever covers it: the record cannot say which it meant. */
const uncovered = <T extends { id: string; shared: boolean }>(all: readonly T[], entries: readonly QueueEntry[], addendum: boolean): T[] =>
  all.filter((one) => one.shared || covering(entries, one.id, addendum).length === 0);

/**
 * Where an addendum's report went, so the sweep can hand it to that session. Never
 * through an id two owners share: that could be another reader's session.
 */
function reportQueued(one: Addendum, entries: readonly QueueEntry[]): string {
  if (one.reportShared) return "report queued by no unambiguous item";
  const by = covering(entries, one.reportId, false);
  if (by.length === 0) return "report queued by no item";
  return by.map((e) => `report queued as ${e.id}, ${e.dispatchedTo === null ? "not dispatched" : `dispatched to ${e.dispatchedTo}`}`).join("; ");
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * The whole list as lines. **The last carries both counts**: the Overseer read it
 * through `tail`, saw only the addenda, and missed 17 reports (Greg, 2026-10-24).
 */
export function renderFeedbackList(document: FeedbackDocument, entries: readonly QueueEntry[]): string[] {
  const { since, read, addenda } = document;
  const reports = uncovered(document.reports, entries, false);
  const lines = [
    `Target: ${document.target}`,
    ...document.problems.map((problem) => `note header unreadable, so it covers nothing: ${problem}`),
    [
      `${read.reports} report(s) since ${since}`,
      ...(read.ignored > 0 ? [`${read.ignored} marked ignored by an admin on /admin/feedback and left out`] : []),
      `${reports.length} named by no note header and no queue item's source.`,
    ].join("; "),
    ...reports.map((one) => one.line),
    "",
  ];
  const tally = (last: string): string => `unswept: ${count(reports.length, "report", "reports")}, ${last} (since ${since})`;
  if (addenda === null) return [...lines, "addenda: not deployed", tally("addenda not deployed")];
  const left = uncovered(addenda.left, entries, true);
  return [
    ...lines,
    `${count(addenda.read, "addendum", "addenda")} since ${since}; ${left.length} named by no note's addenda: header and no queue item's ${ADDENDUM_SOURCE_PREFIX}spya-… source.`,
    ...left.map((one) => [one.about, reportQueued(one, entries), one.words].join("  ·  ")),
    tally(count(left.length, "addendum", "addenda")),
  ];
}
