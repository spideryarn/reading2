/**
 * **An arc whose sentences do not match the parts is asked for once more.**
 *
 * Greg's shelf, 2026-11-20 (spya-bnembp): the model answered, the step refused
 * the answer, and the job failed. Rerun on the same article, 1 call in 12
 * returned 10 sentences for 9 parts. docs/plans/261224a-failed-jobs-on-the-shelf-what-each-was-and-three-fixes.md.
 *
 * The model is stubbed at `streamMessage`; the answers are handed out in order.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { failureKindOf, readerFailureOf } from "../src/job-failure.js";
import { sanitise } from "../src/monitoring-scrub.js";
import type { Block, Tree } from "../src/types.js";

let answers: { text: string; stop?: string; stopDetails?: { type: string }; error?: Error }[] = [];
let calls = 0;

vi.mock("../src/messages-stream.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/messages-stream.js")>();
  return {
    ...real,
    streamMessage: () => {
      const answer = answers[calls++];
      if (!answer) throw new Error("the stage made a call this test did not expect");
      return {
        onText: () => undefined,
        aborted: () => false,
        finalMessage: async () => {
          if (answer.error) throw answer.error;
          return {
            id: "msg_stub",
            type: "message",
            role: "assistant",
            model: "claude-test",
            content: [{ type: "text", text: answer.text, citations: null }],
            stop_reason: answer.stop ?? "end_turn",
            stop_details: answer.stopDetails ?? null,
            stop_sequence: null,
            usage: {
              input_tokens: 10,
              output_tokens: 20,
              cache_read_input_tokens: 3,
              cache_creation_input_tokens: 4,
            },
          };
        },
      };
    },
  };
});

const { generateArc } = await import("../src/arc.js");
const { partsOf } = await import("../src/tree-parts.js");

const blocks: Block[] = JSON.parse(readFileSync("example/blocks.json", "utf8")).blocks;
const tree: Tree = JSON.parse(readFileSync("example/tree.json", "utf8"));
const n = partsOf(tree).length;
const of = (count: number) => ({
  text: JSON.stringify({ arc: Array.from({ length: count }, (_, i) => `sentence ${i + 1}`) }),
});
const run = (opts: { signal?: AbortSignal; deadlineAt?: number } = {}) =>
  generateArc({ article: { slug: tree.slug, blocks, tree, meta: null }, power: "standard", ...opts });
const failure = (p: Promise<unknown>): Promise<Error> =>
  p.then(
    () => expect.unreachable("it should have failed"),
    (e: Error) => e,
  );

beforeEach(() => {
  answers = [];
  calls = 0;
});

describe("generateArc, when the count is wrong", () => {
  it("does not ask twice when the first answer fits", async () => {
    answers = [of(n)];
    const out = await run();
    expect(calls).toBe(1);
    expect(out.outputTokens).toBe(20);
  });

  it.each([
    ["one sentence too many", of(n + 1)],
    ["one too few", of(n - 1)],
    ["an answer that is not JSON", { text: "Here is your arc" }],
  ])("asks once more after %s, and reports what both calls used", async (_name, first) => {
    answers = [first, of(n)];
    const out = await run();
    expect(calls).toBe(2);
    expect(out.arc.entries).toHaveLength(n);
    expect([out.inputTokens, out.outputTokens, out.cacheReadTokens, out.cacheWriteTokens]).toEqual([20, 40, 6, 8]);
  });

  it("stops at two, and says what happened to the reader and to Sentry", async () => {
    answers = [of(n + 1), of(n + 1), of(n)];
    const err = await failure(run());
    expect(calls).toBe(2);
    expect(failureKindOf(err)).toBe("retry");
    expect(readerFailureOf(err, "Writing the arc").message).toMatch(/one sentence for each part.*\[ai-arc-unusable\]$/);
    /* Coded, which is what lets the two numbers through to Sentry. */
    expect(err.message).toBe(
      `Model returned ${n + 1} arc sentences for ${n} parts. Refusing to guess which part each belongs to. [ai-arc-unusable]`,
    );
  });

  it("never certifies a model-supplied length as an authored diagnostic", async () => {
    const text = JSON.stringify({ arc: { length: "PRIVATE_ARTICLE_SENTINEL" } });
    answers = [{ text }, { text }];
    const err = await failure(run());
    const sentry = sanitise(err);
    expect(sentry.error.message).not.toContain("PRIVATE_ARTICLE_SENTINEL");
    expect(sentry.error.stack).not.toContain("PRIVATE_ARTICLE_SENTINEL");
    expect(err.message).not.toContain("PRIVATE_ARTICLE_SENTINEL");
    expect(calls).toBe(2);
    expect(readerFailureOf(err, "Writing the arc").message).toContain("[ai-arc-unusable]");
  });

  it.each([null, {}, { arc: null }, { arc: "x".repeat(n) }, { arc: Array(n).fill(42) }])(
    "asks again after a JSON value with the wrong shape: %j",
    async (value) => {
      answers = [{ text: JSON.stringify(value) }, of(n)];
      const out = await run();
      expect(calls).toBe(2);
      expect(out.arc.entries.map((entry) => entry.text)).toEqual(
        Array.from({ length: n }, (_, i) => `sentence ${i + 1}`),
      );
    },
  );

  it("does not ask again without room left in the claim", async () => {
    answers = [of(n + 1), of(n)];
    const err = await failure(run({ deadlineAt: Date.now() + 5_000 }));
    expect(calls).toBe(1);
    expect(readerFailureOf(err, "Writing the arc").message).toContain("[ai-arc-unusable]");
  });

  it("does not ask again after Stop", async () => {
    answers = [of(n + 1), of(n)];
    await failure(run({ signal: AbortSignal.abort() }));
    expect(calls).toBe(1);
  });

  it("leaves a truncated answer to its own handling", async () => {
    answers = [{ ...of(n), stop: "max_tokens" }, of(n)];
    const err = await failure(run());
    expect(calls).toBe(1);
    expect(readerFailureOf(err, "Writing the arc").message).not.toContain("[ai-arc-unusable]");
  });

  it.each([
    { stop: "refusal" },
    { stopDetails: { type: "refusal" } },
    { stop: "max_tokens", stopDetails: { type: "refusal" } },
  ])("never asks again after a refusal: %j", async (ending) => {
    answers = [{ text: "not JSON", ...ending }, of(n)];
    const err = await failure(run());
    expect(calls).toBe(1);
    expect(readerFailureOf(err, "Writing the arc").message).toContain("[ai-model-refused]");
  });

  it("never asks again after a transport failure", async () => {
    answers = [{ text: "", error: new Error("connection failed") }, of(n)];
    const err = await failure(run());
    expect(calls).toBe(1);
    expect(readerFailureOf(err, "Writing the arc").message).not.toContain("[ai-arc-unusable]");
  });
});
