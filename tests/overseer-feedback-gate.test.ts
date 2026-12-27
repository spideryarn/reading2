/** **Whether the feedback sweep starts Claude**: scripts/overseer-feedback-gate.ts (plan 261227a). */
import { describe, expect, it } from "vitest";

import { feedbackWork, type GateInput, REPLY_AGE_MS } from "../scripts/overseer-feedback-gate.js";
import { idsNamed, questionsCommand, type QuestionsDocument } from "../scripts/overseer-questions.js";
import type { FeedbackDocument } from "../tools/overseer/feedback-list.js";
import { EMPTY_VIEW, type IdeaItem, type QueueView } from "../tools/overseer/idea-queue.js";

const NOW = Date.parse("2026-12-27T12:00:00Z");
const FEEDBACK: FeedbackDocument = { target: "production", since: "2026-10-01T00:00:00Z", problems: [], read: { reports: 9, ignored: 0 }, reports: [], addenda: { read: 0, left: [] } };
const QUESTIONS: QuestionsDocument = { target: "production", replies: [], unpublished: [], differs: [], waitingWithoutQuestion: [], incompleteSplits: [], unreadableNotes: [], abuse: [] };
const report = { id: "spya-aaaaaa", shared: false, line: "a reader's words" };

function item(over: Partial<IdeaItem> & { source: string | null }): IdeaItem {
  const { source, ...rest } = over;
  return {
    id: "qi-aaaaaaaa", title: null, text: "", metadata: { source, waitingOn: null, size: null, areas: [], runs: null },
    authority: { kind: "authorized", by: "greg", revision: 1 }, lifecycle: "queued", needsGreg: false, revision: 1, dispatchedTo: null, ...rest,
  } as unknown as IdeaItem;
}
const queueOf = (...items: IdeaItem[]): QueueView => ({ ...EMPTY_VIEW, items: items.filter((i) => i.lifecycle === "queued" || i.lifecycle === "dispatched"), settled: items.filter((i) => i.lifecycle === "done" || i.lifecycle === "dropped") });
const work = (over: Partial<GateInput>): string[] =>
  feedbackWork({ feedback: FEEDBACK, questions: QUESTIONS, queue: EMPTY_VIEW, liveSessions: () => { throw new Error("nobody should have asked"); }, nowMs: NOW, ...over });
const withReport = { ...FEEDBACK, reports: [report] };

describe("what is work", () => {
  it("is nothing when every reading is empty, and no session is asked after", () => {
    expect(work({})).toEqual([]);
  });

  it("is a report nothing names, by id and without its words", () => {
    expect(work({ feedback: withReport })).toEqual(["report spya-aaaaaa: no record of it, and no queue item names it"]);
  });

  it("is a report whose id two owners share, whatever names it", () => {
    expect(work({ feedback: { ...FEEDBACK, reports: [{ ...report, shared: true }] }, queue: queueOf(item({ source: "spya-aaaaaa", needsGreg: true })) })).toHaveLength(1);
  });

  it("is a report whose session is gone and left no note, and is not one whose session is running", () => {
    const queue = queueOf(item({ source: "spya-aaaaaa", lifecycle: "dispatched", dispatchedTo: "fbaaaaaa-x" }));
    expect(work({ feedback: withReport, queue, liveSessions: () => new Set(["fbaaaaaa-x"]) })).toEqual([]);
    expect(work({ feedback: withReport, queue, liveSessions: () => new Set() })).toEqual([expect.stringContaining("fbaaaaaa-x, which is not running")]);
  });

  it("cannot tell when it needs the live sessions and cannot have them", () => {
    const queue = queueOf(item({ source: "spya-aaaaaa", lifecycle: "dispatched", dispatchedTo: "fbaaaaaa-x" }));
    expect(() => work({ feedback: withReport, queue })).toThrow("nobody should have asked");
  });

  it("is a report whose item is finished, dropped, or was never authorised, when no note says how it ended", () => {
    for (const over of [{ lifecycle: "done" }, { lifecycle: "dropped" }, { authority: { kind: "proposed" } }] as Partial<IdeaItem>[]) {
      expect(work({ feedback: withReport, queue: queueOf(item({ source: "spya-aaaaaa", ...over })) }), JSON.stringify(over)).toHaveLength(1);
    }
  });

  it("is a feedback item ready to dispatch, once; not one waiting on Greg, and not roadmap work", () => {
    expect(work({ feedback: withReport, queue: queueOf(item({ source: "spya-aaaaaa" })) })).toEqual(["queue item qi-aaaaaaaa: about feedback, and ready to dispatch"]);
    expect(work({ queue: queueOf(item({ source: "q-aaaaaa" })) })).toHaveLength(1);
    expect(work({ feedback: withReport, queue: queueOf(item({ source: "spya-aaaaaa", needsGreg: true })) })).toEqual([]);
    expect(work({ queue: queueOf(item({ source: "greg" }), item({ source: null })) })).toEqual([]);
  });

  it("is an addendum nothing names; a bare id in the queue is its report and does not cover it", () => {
    const left = [{ id: "spya-bbbbbb", shared: false, reportId: "spya-aaaaaa", reportShared: false, about: "x", words: "y" }];
    const feedback = { ...FEEDBACK, addenda: { read: 1, left } };
    expect(work({ feedback, queue: queueOf(item({ source: "spya-bbbbbb", needsGreg: true })) })).toHaveLength(1);
    expect(work({ feedback, queue: queueOf(item({ source: "addendum:spya-bbbbbb", needsGreg: true })) })).toEqual([]);
  });

  it("is a partial reading: addenda with no table, and a note nobody can parse, said once", () => {
    expect(work({ feedback: { ...FEEDBACK, addenda: null } })).toHaveLength(1);
    expect(work({ feedback: { ...FEEDBACK, problems: ["x.md: bad"] }, questions: { ...QUESTIONS, unreadableNotes: ["x.md: bad"] } })).toEqual(["note header unreadable: x.md: bad"]);
  });

  it("is a reply the Overseer has had two hours to act on, unless it is waiting on Greg", () => {
    const reply = (ageMs: number) => ({ ...QUESTIONS, replies: [{ id: "spya-cccccc", questionId: "q-aaaaaa", title: null, createdAt: new Date(NOW - ageMs).toISOString() }] });
    expect(work({ questions: reply(REPLY_AGE_MS - 1) })).toEqual([]);
    expect(work({ questions: reply(REPLY_AGE_MS) })).toHaveLength(1);
    expect(work({ questions: reply(REPLY_AGE_MS), queue: queueOf(item({ source: "greg spya-cccccc", needsGreg: true })) })).toEqual([]);
  });

  it("is a queued addendum or reply whose session is gone too: its report's note does not cover it (Sol's R2)", () => {
    const addendum = { ...FEEDBACK, addenda: { read: 1, left: [{ id: "spya-bbbbbb", shared: false, reportId: "spya-aaaaaa", reportShared: false, about: "x", words: "y" }] } };
    const reply = { ...QUESTIONS, replies: [{ id: "spya-cccccc", questionId: "q-aaaaaa", title: null, createdAt: "2026-12-27T00:00:00Z" }] };
    const sent = (source: string) => queueOf(item({ source, lifecycle: "dispatched", dispatchedTo: "gone" }));
    expect(work({ feedback: addendum, queue: sent("addendum:spya-bbbbbb"), liveSessions: () => new Set() })).toHaveLength(1);
    expect(work({ questions: reply, queue: sent("q-aaaaaa spya-cccccc"), liveSessions: () => new Set() })).toHaveLength(1);
    expect(work({ questions: reply, queue: sent("q-aaaaaa spya-cccccc"), liveSessions: () => new Set(["gone"]) })).toEqual([]);
  });

  it.each(["unpublished", "differs", "waitingWithoutQuestion", "incompleteSplits"] as const)("is anything under %s", (list) => {
    expect(work({ questions: { ...QUESTIONS, [list]: ["q-aaaaaa"] } })).toEqual([expect.stringContaining("q-aaaaaa")]);
  });
});

describe("the app's document", () => {
  const document = { schema: 1, kind: "feedback-questions", ...QUESTIONS };
  it("is read whole or refused", () => {
    expect(questionsCommand.parse(document)).toMatchObject({ ok: true });
    expect(questionsCommand.parse({ ...document, schema: 2 })).toMatchObject({ ok: false, why: expect.stringContaining("schema 2") });
    for (const key of ["target", "replies", "unpublished", "differs", "waitingWithoutQuestion", "incompleteSplits", "unreadableNotes", "abuse"]) {
      expect(questionsCommand.parse({ ...document, [key]: undefined }), key).toMatchObject({ ok: false });
    }
    expect(questionsCommand.parse({ ...document, replies: [{ id: "spya-aaaaaa" }] })).toMatchObject({ ok: false });
  });
  it("names ids as whole words", () => {
    expect([...idsNamed("spya-aaaaaa addendum:spya-bbbbbb,q-cccccc spya-toolong1")]).toEqual(["spya-aaaaaa", "addendum:spya-bbbbbb"]);
  });
});
