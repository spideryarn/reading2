/**
 * What the label pass does when a batch comes back one label short.
 *
 * **The failure this file is about happened in production twice**, on a
 * 244-block Wolfram article, 2026-08-30: *"this call asked for 58 labels and got
 * 57, missing 4. Nothing has been written."* One label out of fifty-eight, and
 * the whole ingest died — after re-buying all fifty-eight a second time, for
 * byte-identical numbers.
 *
 * It is not a bug in this code and no retry can fix it. Stage 3 strips that
 * article's eighty Wolfram Language code cells to empty paragraphs, leaving bare
 * lead-in fragments pointing at nothing — one of them is the single word "or".
 * The prompt demands 6–20 words that are *"a CLAIM or a MOVE"* and forbids
 * introducing a fact that is not in the paragraph, and for a fragment whose fact
 * was in the stripped image those instructions are **jointly unsatisfiable**, so
 * skipping it is the compliant move. Third recorded instance of the shape; see
 * `BatchIncomplete` in src/labels.ts for the other two.
 *
 * So there are three behaviours here, in rising order of risk, and the tests
 * follow that order:
 *
 * 1. re-ask for **only the paragraphs that are missing**, rather than re-buying
 *    the whole batch;
 * 2. if that also comes back short, **accept the batch with the gap** — but only
 *    within a per-batch budget;
 * 3. and **report what was dropped**, because an unlabelled leaf renders as
 *    nothing at all rather than as an error. That is the whole risk of item 2:
 *    docs/reusable/silent-success.md.
 *
 * Deterministic — the model call is replaced with a scripted answer, so no
 * network and no key. docs/project/testing.md.
 */
import { describe, expect, it, beforeEach, vi } from "vitest";
import type { Block, NodeId, Tree, TreeNode } from "../src/types.js";
import { labelsAnswer } from "./helpers/labels-wire.js";
import { nullCheckpointStore } from "../src/store/checkpoints.js";
import { splitIntoBlocks } from "../src/blocks.js";
import { checkTree } from "../src/tree-invariants.js";
import {
  STRIPPED_MEDIA_LEAD_INS,
  block as advBlock,
  flatTree,
} from "./fixtures/adversarial-shapes.js";

/**
 * The scripted transport.
 *
 * `vi.hoisted` because `vi.mock`'s factory is lifted above the imports, so it
 * cannot close over an ordinary `const` declared below it — and a factory that
 * reads one gets a TDZ error at import time rather than anything readable.
 */
const wire = vi.hoisted(() => ({
  /** Every request body that reached the wire, in order. */
  calls: [] as { maxTokens: number; parts: string[]; format: unknown }[],
  /** What to answer, indexed by call number. Set by each test. */
  answers: [] as Array<string | { fail: () => never } | ((parts: string[]) => string)>,
  /** Network attempts reported by each logical call, indexed by call number. */
  attempts: [] as number[],
}));

vi.mock("../src/messages-stream.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/messages-stream.js")>();
  return {
    ...actual,
    /* Only the transport is replaced. `wasRefused` and the rest stay real, so
       this test drives the same parsing, budgeting and retry code the pipeline
       does — a stub that answered `parseLabels` directly would prove nothing
       about the path a live run takes. */
    streamMessage: (_task: string, body: Record<string, unknown>) => {
      const content = (body.messages as { content: { text: string }[] }[])[0]!.content;
      const at = wire.calls.length;
      wire.calls.push({
        maxTokens: body.max_tokens as number,
        parts: content.map((p) => p.text),
        format: (body.output_config as { format?: unknown } | undefined)?.format,
      });
      const scripted = wire.answers[at];
      if (scripted === undefined) throw new Error(`No scripted answer for call ${at + 1}`);
      const answer = typeof scripted === "function" ? scripted(content.map((p) => p.text)) : scripted;
      const stop = answer === "TRUNCATED" ? "max_tokens" : "end_turn";
      return {
        onText: () => {},
        aborted: () => false,
        attempts: () => wire.attempts[at] ?? 1,
        finalMessage: async () => {
          if (typeof answer !== "string") return answer.fail();
          return {
            id: "msg_test",
            type: "message",
            role: "assistant",
            model: "test",
            content: [{ type: "text", text: answer === "TRUNCATED" ? "{" : answer }],
            stop_reason: stop,
            stop_sequence: null,
            usage: {
              input_tokens: 1000,
              output_tokens: 500,
              cache_read_input_tokens: 0,
              cache_creation_input_tokens: 0,
            },
          };
        },
      };
    },
  };
});

const { generateLabels, LABELS_OUTPUT_SCHEMA, LabelsFailed } = await import("../src/labels.js");
type LabelsFailed = import("../src/labels.js").LabelsFailed;
const { sanitise } = await import("../src/monitoring-scrub.js");

function block(i: number): Block {
  const id = `spya-${String(i).padStart(6, "0")}`;
  return {
    id,
    tag: "p",
    kind: "text",
    text: `Paragraph ${i} says something about the matter at hand.`,
    words: 9,
    html: `<p id="${id}">Paragraph ${i}</p>`,
    gistable: true,
  };
}

/** One section holding `n` leaves — so `planBatches` produces exactly one batch. */
function oneSection(n: number): { tree: Tree; blocks: Block[] } {
  const blocks = Array.from({ length: n }, (_, i) => block(i));
  const nodes: Record<NodeId, TreeNode> = {};
  const rootId = "n0001";
  const sectionId = "n0002";
  const leafIds: NodeId[] = [];
  blocks.forEach((b, i) => {
    const id = `n${String(i + 3).padStart(4, "0")}`;
    nodes[id] = { id, depth: 2, parent: sectionId, children: [], range: [b.id, b.id], title: "" };
    leafIds.push(id);
  });
  nodes[sectionId] = {
    id: sectionId,
    depth: 1,
    parent: rootId,
    children: leafIds,
    range: [blocks[0]!.id, blocks[n - 1]!.id],
    title: "The only section",
    gist: "It argues something.",
  };
  nodes[rootId] = {
    id: rootId,
    depth: 0,
    parent: null,
    children: [sectionId],
    range: [blocks[0]!.id, blocks[n - 1]!.id],
    title: "Whole piece",
  };
  return { tree: { version: "toc/1", rootId, nodes, slug: "test" } as Tree, blocks };
}

/**
 * Twenty words no two of which share a stem, one per block.
 *
 * `contentWords` in src/labels.ts drops stopwords and anything under three
 * characters, so a shift is only detectable when each block has vocabulary of
 * its own — which is exactly the article property `detectShift` documents itself
 * as unable to read (verse, a table of near-identical rows).
 */
const WORDS = [
  "zebra", "harpsichord", "basalt", "meridian", "quinine", "tundra", "vellum", "cobalt",
  "sorghum", "trebuchet", "plankton", "obsidian", "marzipan", "kestrel", "fulcrum", "juniper",
  "lagoon", "pemmican", "sextant", "walrus",
];

/** The model's answer: a label for each of these ordinals and no others. */
function answering(ordinals: number[], how = "A claim about paragraph"): string {
  return labelsAnswer({
    labels: ordinals.map((n) => [n, `${how} ${n}, said at a workable length`]),
  });
}

/** 1…n with `gaps` left out — what a model that skipped a fragment returns. */
function allBut(n: number, gaps: number[], how?: string): string {
  const ordinals = Array.from({ length: n }, (_, i) => i + 1).filter((x) => !gaps.includes(x));
  return how === undefined ? answering(ordinals) : answering(ordinals, how);
}

beforeEach(() => {
  wire.calls.length = 0;
  wire.answers.length = 0;
  wire.attempts.length = 0;
});

describe("a batch that comes back short", () => {
  it("re-asks for the missing paragraph only, not for the whole batch again", async () => {
    /* The production shape exactly: 58 asked for, 57 back, paragraph 4 absent.
       Before this, the answer was to re-buy all 58 at double the reasoning
       allowance — which failed identically three times on record, because the
       drop is a property of one line of the prompt rather than of sampling. */
    const { tree, blocks } = oneSection(58);
    wire.answers.push(allBut(58, [4]));
    wire.answers.push(answering([4], "A repaired claim about paragraph"));

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(wire.calls.length).toBe(2);
    const second = wire.calls[1]!;
    // Named, so the model is told what to write rather than asked again in hope.
    expect(second.parts.join("\n")).toMatch(/paragraph 4\b/);
    /* And it budgets for one label rather than 58. The ceiling itself barely
       moves — most of it is the reasoning reservation, which is a ceiling and
       not a purchase — so what is asserted is the part that is the saving: the
       answer allowance, at `55` tokens a label in `runBatch`, drops by exactly
       the 57 labels this call is not re-buying. */
    expect(wire.calls[0]!.maxTokens - second.maxTokens).toBe(57 * 55);

    expect(Object.keys(run.labels).length).toBe(58);
    expect(run.dropped).toEqual([]);
    /* **One batch, two requests, and `calls` has to say two.** It said one until
       2026-08-31, because it was the length of the record list. `calls` is what
       the cache figures are read against — zero reads is expected on a run of
       one request and a bug on a run of two — so a repaired batch reporting one
       call made a dead cache indistinguishable from nothing to read. */
    expect(run.batches).toBe(1);
    expect(run.calls).toBe(2);
  });

  it("keeps the labels the first call got right, rather than replacing them", async () => {
    // The saving is the whole point: 57 answers already paid for are kept, and
    // only the one that is missing is bought again.
    const { tree, blocks } = oneSection(58);
    wire.answers.push(allBut(58, [4], "First-pass claim about paragraph"));
    wire.answers.push(answering([4], "Second-ask claim about paragraph"));

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(run.labels[blocks[0]!.id]).toContain("First-pass claim");
    expect(run.labels[blocks[3]!.id]).toContain("Second-ask claim");
  });

  it("asks once and once only when the answer came back whole", async () => {
    // The control. A repair that fires on a healthy batch would double the bill
    // of the most expensive step in the pipeline and nothing would be red.
    const { tree, blocks } = oneSection(12);
    wire.answers.push(allBut(12, []));

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(wire.calls.length).toBe(1);
    expect(run.dropped).toEqual([]);
  });

  it("counts every network attempt inside one logical batch call", async () => {
    const { tree, blocks } = oneSection(12);
    wire.answers.push(allBut(12, []));
    wire.attempts.push(2);

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(wire.calls).toHaveLength(1);
    expect(run.calls).toBe(2);
    expect(run.file.batches?.[0]?.requests).toBe(2);
  });

  it("still re-draws the whole batch when the answer was truncated", async () => {
    /* A truncation is a different failure with a different answer: nothing came
       back to keep, and the fix is room to think, so the whole batch goes again
       at double the reasoning allowance. Pinned here because the shortfall path
       above routes around that retry, and routing around it for *every*
       BatchIncomplete would have silently removed it. */
    const { tree, blocks } = oneSection(12);
    wire.answers.push("TRUNCATED");
    wire.answers.push(allBut(12, []));

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(wire.calls.length).toBe(2);
    expect(wire.calls[1]!.maxTokens).toBeGreaterThan(wire.calls[0]!.maxTokens);
    expect(Object.keys(run.labels).length).toBe(12);
    /* And the truncated attempt is still on the bill. It was paid for, and the
       ledger (src/ai-spend.ts) records it at the wire — a record holding only
       the re-draw would have `labels.json` and the ledger disagreeing about the
       most expensive step in the pipeline, quietly, on exactly the runs where
       somebody is looking. */
    expect(run.calls).toBe(2);
    expect(run.file.batches?.[0]?.requests).toBe(2);
    expect(run.inputTokens).toBe(2000);
    expect(run.outputTokens).toBe(1000);
  });
});

/**
 * **A batch the planner hands over can always be asked for twice.** A
 * truncated batch is re-drawn at double the reasoning allowance, and until
 * 2026-10-06 the planner only asked whether the *first* call fitted: a section
 * of 1,742 to 2,032 paragraphs was one batch whose re-draw threw
 * `TooLongForOnePass` before it was sent, so one truncation lost the article's
 * labels with one request made. GPT Sol, A1 of
 * docs/plans/261005j-stage-1a-rest-A-code-review-sol.md.
 */
describe("a section whose re-draw would not fit one answer", () => {
  it("is asked about in windows, so a truncated call is re-drawn and the labels arrive", async () => {
    const N = 1742;
    const { tree, blocks } = oneSection(N);
    /* Whatever a call asks for, answer all of it; the first call is cut short. */
    const all = (parts: string[]): string =>
      allBut(new Set(parts.join("\n").match(/^\[\d+\]/gm) ?? []).size, []);
    wire.answers.push("TRUNCATED");
    for (let i = 0; i < 200; i++) wire.answers.push(all);

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(Object.keys(run.labels).length).toBe(N);
    /* More than the two requests one batch would take, and the cut-short one is among them. */
    expect(run.batches).toBeGreaterThan(1);
    expect(wire.calls.length).toBe(run.batches + 1);
    expect(run.calls).toBe(run.batches + 1);
  });
});

describe("when the re-ask comes back short too", () => {
  it("accepts the batch with the gap, and says which block it dropped", async () => {
    /* The bounded partial accept. The alternative is what production did: throw
       away 57 good labels and fail the ingest over a paragraph whose entire text
       is the word "or". */
    const { tree, blocks } = oneSection(58);
    wire.answers.push(allBut(58, [4]));
    wire.answers.push(labelsAnswer({ labels: [] }));

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(wire.calls.length).toBe(2);
    expect(run.dropped).toEqual([blocks[3]!.id]);
    expect(Object.keys(run.labels).length).toBe(57);
    expect(run.labels[blocks[3]!.id]).toBeUndefined();
  });

  it("records the drop in labels.json, so the eval is not left to guess", async () => {
    /* "The eval had to be told" — the sharpest lesson of the R2/R3 build. A
       repair inside the code under measurement silently redefines the
       measurement: without this field, evals/structure-labels.ts reads coverage below
       1 and prints INCOMPLETE for an article that is behaving as designed. */
    const { tree, blocks } = oneSection(58);
    wire.answers.push(allBut(58, [4]));
    wire.answers.push(labelsAnswer({ labels: [] }));

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(run.file.dropped).toEqual([blocks[3]!.id]);
  });

  it("refuses when more of the batch is missing than the budget allows", async () => {
    // 3 of 58 is past `max(1, ceil(2% of 58))` = 2, so this is not a fragment
    // the model could not label — it is a batch that went wrong.
    const { tree, blocks } = oneSection(58);
    wire.answers.push(allBut(58, [4, 9, 40]));
    wire.answers.push(labelsAnswer({ labels: [] }));

    await expect(generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() })).rejects.toThrow(
      /missing paragraphs 4, 9, 40/,
    );
  });

  it("gives a fifty-block batch one label of slack and no more", async () => {
    /* 2% of fifty is exactly one, so this is the budget at its tightest: one
       dropped label accepted, two refused.
       **Fifty rather than twelve, and the twelve was the point of the old
       version of this test.** Partial acceptance now also requires the shift
       check to have had enough labels to vote with — see the test below — and a
       batch of twelve minus a drop is eleven, one under `MIN_SHIFT_EVIDENCE`.
       The budget and the evidence rule are two separate refusals, and this test
       is about the budget, so it uses a batch where the other one is satisfied. */
    const { tree, blocks } = oneSection(50);
    wire.answers.push(allBut(50, [7]));
    wire.answers.push(labelsAnswer({ labels: [] }));
    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });
    expect(run.dropped).toEqual([blocks[6]!.id]);

    wire.calls.length = 0;
    wire.answers.length = 0;
    wire.answers.push(allBut(50, [7, 8]));
    wire.answers.push(labelsAnswer({ labels: [] }));
    await expect(generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() })).rejects.toThrow(
      /missing paragraphs 7, 8/,
    );
  });

  it("refuses a gap it could not shift-check, however small the gap", async () => {
    /**
     * **The guard we promise on this path is `detectShift`, and on a small batch
     * it cannot run at all.**
     *
     * `MIN_SHIFT_EVIDENCE` is 12, so a batch of twelve with one label missing
     * offers eleven votes and `detectShift` abstains — the honest answer for an
     * article it cannot read, and a silent pass here. `planBatches` has no
     * minimum batch size (a short final batch is left short), so this is not a
     * hypothetical shape.
     *
     * The choice is between publishing a set nothing checked and failing the
     * ingest loudly. Loudly: a displaced set of labels renders as confident
     * prose about the wrong paragraphs, and nothing downstream can see it.
     */
    const { tree, blocks } = oneSection(12);
    wire.answers.push(allBut(12, [7]));
    wire.answers.push(labelsAnswer({ labels: [] }));

    await expect(generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() })).rejects.toThrow(
      /could not be checked for a displacement/,
    );
  });

  it("labels a heading from its own text rather than spending the drop budget on it", async () => {
    /**
     * A heading's label is the heading, copied — `onto` already reads it off the
     * block rather than trusting the model with it. So a heading whose ordinal
     * never came back is not an unlabellable paragraph; it is a label we already
     * hold. Dropping it would leave a bare row in the outline for a block whose
     * text is sitting right there, and would spend the batch's one-label budget
     * on it into the bargain.
     */
    const { tree, blocks } = oneSection(20);
    const withHeading = blocks.map((b, i) =>
      i === 6 ? { ...b, tag: "h2", text: "What The Section Is Called" } : b,
    );
    wire.answers.push(allBut(20, [7]));
    wire.answers.push(labelsAnswer({ labels: [] }));

    const run = await generateLabels({ power: "standard", tree, blocks: withHeading, slug: "test", checkpoints: nullCheckpointStore() });

    expect(run.dropped).toEqual([]);
    expect(run.labels[blocks[6]!.id]).toBe("What The Section Is Called");
    expect(Object.keys(run.labels).length).toBe(20);
  });

  it("refuses when the drops together fall through the article's own floor", async () => {
    /**
     * **The backstop, on the path that did not have one.**
     *
     * `droppedBudget` is per batch and cannot see the article, so the floor of
     * one is spendable once per batch however small the batches are. Nineteen
     * paragraphs losing one is 94.7% covered, under `COVERAGE_FLOOR` — and
     * `generateStructure` would have refused it while `npm run labels -- <dir>`
     * merged and wrote `tree.json` regardless, because the only check was in the
     * caller. Both paths ran `assertEveryBlockLabelled`, so that is where it
     * goes — and when that second path was deleted on 2026-09-05 the check
     * needed no thought, which is the argument for where it lives. GPT Sol's
     * review of stage 1b, finding 4.
     *
     * Nineteen is the boundary rather than a round number: twenty would come out
     * at exactly 0.95 and be allowed.
     */
    const { tree, blocks } = oneSection(19);
    wire.answers.push(allBut(19, [7]));
    wire.answers.push(labelsAnswer({ labels: [] }));

    await expect(generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() })).rejects.toThrow(
      /were dropped by the batches that asked for them/,
    );
  });

  it("never accepts a batch whose labels sat on the wrong paragraphs", async () => {
    /**
     * **The hole a partial accept opens if nobody looks.**
     *
     * `detectShift` is the check for the one wrong answer `parseLabels` cannot
     * see: a model that loses count and describes paragraph n+1 in label n. It
     * used to run after the parse — so on a batch that came back *short*, the
     * parse threw first and the shift check never ran at all. Accept that
     * batch's partial answer and every label in it is one paragraph out, with
     * nothing red and no gap: the reader gets 19 confident labels for the wrong
     * 19 paragraphs. That is a worse failure than the one the accept exists to
     * avoid, and it is the reason `acceptGap` checks what it is about to keep.
     *
     * Blocks with distinctive vocabulary, and labels that borrow the *next*
     * block's word — which is what a real ±1 displacement looks like.
     */
    const { tree, blocks } = oneSection(20);
    const distinct = blocks.map((b, i) => ({
      ...b,
      text: `This passage concerns ${WORDS[i]} and nothing else whatsoever.`,
    }));
    const shifted = labelsAnswer({
      labels: Array.from({ length: 20 }, (_, i) => i + 1)
        .filter((n) => n !== 7)
        .map((n) => [n, `A claim concerning ${WORDS[n] ?? "afterwards"} at some length`]),
    });
    wire.answers.push(shifted);
    wire.answers.push(answering([7], `A claim concerning ${WORDS[7]} in the`));

    await expect(generateLabels({ power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore() })).rejects.toThrow(
      /match the paragraph after it/,
    );
  });

  it("checks the merged set for a shift before it accepts a gap", async () => {
    /* The same hole by the other door, and the one that needs its own test:
       both calls come back short, so nothing upstream ever looks at the merged
       set and the only thing standing between the reader and 19 displaced
       labels is `acceptGap` checking what it is about to keep. Delete that line
       and this run succeeds.

       Two missing, one repaired, so the surviving gap is one — inside the
       budget for a batch of twenty, which is what gets the run as far as the
       check. */
    const { tree, blocks } = oneSection(20);
    const distinct = blocks.map((b, i) => ({
      ...b,
      text: `This passage concerns ${WORDS[i]} and nothing else whatsoever.`,
    }));
    const displaced = (n: number): string =>
      `A claim concerning ${WORDS[n] ?? "afterwards"} at some length`;
    wire.answers.push(
      labelsAnswer({
        labels: Array.from({ length: 20 }, (_, i) => i + 1)
          .filter((n) => n !== 7 && n !== 12)
          .map((n) => [n, displaced(n)]),
      }),
    );
    // Answers one of the two it was asked for: a shortfall in its own right.
    wire.answers.push(labelsAnswer({ labels: [[7, displaced(7)]] }));

    await expect(generateLabels({ power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore() })).rejects.toThrow(
      /match the paragraph after it/,
    );
  });

  it("refuses the gap when the second attempt was not itself a shortfall", async () => {
    /**
     * **"The model omitted this twice" is the whole warrant for accepting a
     * gap, and one omission followed by no usable answer is not that.**
     *
     * A truncation, a refusal, a 429 or a malformed shape leaves no partial
     * answer and no statement about which paragraphs the model would not write
     * — so there is nothing saying the missing one is unlabellable rather than
     * lost to a transient. Accepting on the strength of the *first* error alone
     * turns "we asked twice and it declined twice" into "we asked twice and the
     * second ask fell over", which is a different fact with a different answer:
     * fail, and let the queue retry the batch.
     *
     * This test asserted the opposite until 2026-08-30. GPT Sol's review of
     * stage 1b, finding 2.
     */
    const { tree, blocks } = oneSection(20);
    wire.answers.push(allBut(20, [7]));
    wire.answers.push("TRUNCATED");

    const message = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() }).then(
      () => "it did not throw at all",
      (err: unknown) => (err instanceof Error ? err.message : String(err)),
    );
    expect(message).toMatch(/failed twice/);
    // And it says which of the several refusals this was.
    expect(message).toMatch(/did not come back short/);
  });

  it("does not turn a shift the repair found back into an accepted gap", async () => {
    /**
     * **The P0 this file was reopened for, and it is the shape of the guard that
     * was deleted for being unredenable.**
     *
     * `repairShortfall` merges the two answers and shift-checks the merged set,
     * which is the right set to check. But the `BatchIncomplete` it throws
     * carries no `shortfall`, so before this test the outer catch handed it to
     * `acceptGap` — which threw the repaired labels away, fell back to the
     * *first* call's partial set, and shift-checked that instead.
     *
     * `MIN_SHIFT_EVIDENCE` is 12, and the two sets are one label apart, so
     * "merged detects, partial abstains" needs the merged set to land on exactly
     * 12 votes. Thirteen blocks does it: labels 1–12 each match the paragraph
     * after them, label 13 names a word no block contains and so casts no vote.
     * Drop one of the twelve and the evidence is 11, one under the threshold,
     * and the check that just fired goes silent. The run then publishes twelve
     * displaced labels and calls the thirteenth a drop.
     */
    const { tree, blocks } = oneSection(13);
    const distinct = blocks.map((b, i) => ({
      ...b,
      text: `This passage concerns ${WORDS[i]} and nothing else whatsoever.`,
    }));
    /* Every label describes the block after its own — a real ±1 displacement.
       `WORDS[13]` is in no block of a 13-block batch, so ordinal 13 is the one
       label with no lexical signal either way. */
    const displaced = (n: number): string =>
      `A claim concerning ${WORDS[n] ?? "afterwards"} at some length`;

    wire.answers.push(
      labelsAnswer({
        labels: Array.from({ length: 13 }, (_, i) => i + 1)
          .filter((n) => n !== 7)
          .map((n) => [n, displaced(n)]),
      }),
    );
    /* Since 2027-01-02 the run of eleven gives the short answer away before the re-ask, so this is
       a re-draw that failed too. The test after this one reaches the merged check. */
    wire.answers.push(labelsAnswer({ labels: [[7, displaced(7)]] }));

    await expect(generateLabels({ power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore() })).rejects.toThrow(
      /describe later paragraphs/,
    );
  });

  it("refuses the merged set when only the re-ask's label completes the slide", async () => {
    /* Labels 12 to 17 are one paragraph out, and 17 does not count, because the paragraph it describes
       has a good label of its own. With 15 missing that is a run of four, too short to refuse. The
       re-ask's 15 makes five. Without the merged check the other nineteen would be published
       with 15 as a drop. */
    const { tree, blocks } = oneSection(20);
    const distinct = blocks.map((b, i) => ({
      ...b,
      text: `This passage concerns ${WORDS[i]} and nothing else whatsoever.`,
    }));
    const label = (n: number): string => `A claim concerning ${WORDS[n >= 12 && n <= 17 ? n : n - 1]} at some length`;
    const ordinals = Array.from({ length: 20 }, (_, i) => i + 1).filter((n) => n !== 15);
    wire.answers.push(labelsAnswer({ labels: ordinals.map((n) => [n, label(n)]) }));
    wire.answers.push(labelsAnswer({ labels: [[15, label(15)]] }));

    await expect(generateLabels({ power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore() })).rejects.toThrow(
      /the repaired set is displaced/,
    );
  });

  it("keeps whatever the re-ask did answer, and drops only the rest", async () => {
    // Two missing, one repaired: the drop is one, which is inside the budget.
    const { tree, blocks } = oneSection(58);
    wire.answers.push(allBut(58, [4, 9]));
    wire.answers.push(answering([9], "A repaired claim about paragraph"));

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(run.dropped).toEqual([blocks[3]!.id]);
    expect(run.labels[blocks[8]!.id]).toContain("repaired");
  });
});

/* --------------------------------------------------------------------------
 * The same three behaviours, driven from a hostile **article**.
 * ----------------------------------------------------------------------- */

/**
 * **Every test above scripts a hostile model response over an article where
 * every block is labellable.** That is the gap
 * docs/postmortems/260830e-nav-labels-asked-58-got-57.md asked to close in as
 * many words — *"a test with a hostile article, not a hostile response"* — and
 * it is the same gap 260830a found from the other end: a batching fixture whose
 * every block is nine words "cannot see a block that is not".
 *
 * So these two run the identical machinery over a batch that really contains a
 * block no model can label, produced by the **real splitter** from the markup
 * shape that produced it in production (tests/fixtures/adversarial-shapes.ts).
 * The response is still scripted, because determinism requires it — but it is
 * now a plausible response *to this input* rather than an arbitrary omission.
 *
 * Why paragraph 4 of 58: that is the production shape exactly, and the ordinal
 * the two identical failures both named.
 */
describe("a hostile article, rather than a hostile response", () => {
  /** The one block in the fixture that no model can write a claim about. */
  const strandedLeadIn = (): Block => {
    const { blocks } = splitIntoBlocks(STRIPPED_MEDIA_LEAD_INS);
    const stranded = blocks.find((b) => b.text.trim() === "or");
    /* Not `!` — if the fixture ever stops carrying the shape, this must say so
       here rather than fail as a confusing assertion sixty lines down. */
    if (stranded === undefined) {
      throw new Error("the stripped-media fixture no longer carries a stranded one-word lead-in");
    }
    return stranded;
  };

  /**
   * Fifty-eight blocks with the real stranded lead-in standing at paragraph 4,
   * and a tree `checkTree` accepts.
   *
   * **Built rather than borrowed from `oneSection`, and that is the point.**
   * `oneSection`'s tree does not pass `checkTree` — no root gist, a section
   * restating the root, ids outside the id alphabet — and `generateLabels` does
   * not validate any of that, so it works fine and a test's claim to be running
   * "the real pipeline over an article" quietly becomes false. Asserted sound
   * below rather than assumed. GPT Sol's stage review, 2026-09-08.
   */
  function hostileSection(): { tree: Tree; blocks: Block[] } {
    const stranded = strandedLeadIn();
    const blocks = Array.from({ length: 58 }, (_, i) =>
      i === 3 ? stranded : advBlock(i, `Paragraph ${i} says something about the matter at hand.`),
    );
    const tree = flatTree(blocks, "hostile");
    expect(
      checkTree(blocks, tree).problems,
      "the article this batch is planned over must itself be sound",
    ).toEqual([]);
    return { tree, blocks };
  }

  it("re-asks for the unlabellable paragraph, naming it", async () => {
    const { tree, blocks } = hostileSection();
    expect(blocks[3]!.text).toBe("or");

    wire.answers.push(allBut(58, [4]));
    /* Literally the paragraph's own word, which is what the re-ask asks for:
       "if a paragraph is a fragment with little in it, a short label made of its
       own words is fine — better than none". `answering()` would have produced
       "A short label made of its own words 4, said at a workable length", which
       is a normal label wearing the sentence rather than the contract being
       exercised. GPT Sol's stage review. */
    wire.answers.push(labelsAnswer({ labels: [[4, "or"]] }));

    const run = await generateLabels({
      power: "standard",
      tree,
      blocks,
      slug: "test",
      checkpoints: nullCheckpointStore(),
    });

    expect(wire.calls.length).toBe(2);
    expect(wire.calls[1]!.parts.join("\n")).toMatch(/paragraph 4\b/);
    expect(Object.keys(run.labels).length).toBe(58);
    expect(run.dropped).toEqual([]);
  });

  it("accepts the batch and names the drop when the paragraph is refused twice", async () => {
    /* **The behaviour that would have prevented the outage.** In production this
       article died: `parseLabels` demanded all 58, got 57, and threw away a call
       that had done its job 57 times — twice, byte-identically, because the
       failure is a property of one line of the input and no retry can move it.
       Now the gap is accepted within `droppedBudget` and *reported*, which is
       what makes accepting it safe: an unlabelled leaf renders as nothing at
       all, so without the number this would be a silent success. */
    const { tree, blocks } = hostileSection();

    wire.answers.push(allBut(58, [4]));
    wire.answers.push(allBut(58, [4]));

    const run = await generateLabels({
      power: "standard",
      tree,
      blocks,
      slug: "test",
      checkpoints: nullCheckpointStore(),
    });

    expect(run.dropped, "the drop is named by block id, not merely counted").toEqual([
      blocks[3]!.id,
    ]);
    expect(Object.keys(run.labels).length).toBe(57);
  });
});

/**
 * **One bad pair, not one missing pair.** SPIDERYARN-READING2-43, 2026-09-24:
 * an imported PDF's labels step died with Sentry reading `Error: Error`, top
 * frame `readPairs`, and Greg's Retry then succeeded. Every fault `readPairs`
 * found in a single pair — an empty label, an ordinal given twice, an ordinal
 * that is not an integer, an entry that is not a pair — was a plain `Error`,
 * and the retry loop retries only a `BatchIncomplete`, so one bad pair in
 * fifty-eight ended the step on the first draw. The same model *omitting* that
 * pair would have been re-asked, and forgiven within the budget.
 * docs/plans/260924e-a-malformed-label-pair-kills-the-step-without-a-retry.md.
 */
/**
 * **SPIDERYARN-READING2-QR**: the format was asked for in prose, so a batch could break it, and the
 * one re-draw could break it again. Two of six draws of one real batch did.
 * docs/postmortems/270101c-the-last-stage-without-a-schema-lost-its-format-twice.md.
 */
describe("the answer's format is enforced, not only asked for", () => {
  it("sends the strict schema on the ask, the re-ask and the re-draw", async () => {
    const format = { type: "json_schema", schema: LABELS_OUTPUT_SCHEMA };
    const { tree, blocks } = oneSection(12);
    wire.answers.push(allBut(12, [4]), answering([4]));
    await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });
    wire.answers.push("TRUNCATED", allBut(12, []));
    await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(wire.calls.map((c) => c.format)).toEqual([format, format, format, format]);
  });
});

/**
 * **Labels that slide, rather than shift by one.** Measured 2027-01-01 on a real article: the model
 * wrote nothing for eight stray note markers but did not skip their numbers, so its labels went
 * from one paragraph out to eight, and the last eight numbers were missing.
 */
describe("labels that slide several paragraphs out", () => {
  const { tree, blocks } = oneSection(20);
  const distinct = blocks.map((b, i) => ({
    ...b,
    text: `This passage concerns ${WORDS[i]} and nothing else whatsoever.`,
  }));
  const about = (i: number): string => `A claim concerning ${WORDS[i]} at some length`;
  /** Paragraphs 3, 6, 9 and 12 get no label, and their numbers go to the paragraph after. */
  const described = Array.from({ length: 20 }, (_, i) => i).filter((i) => ![2, 5, 8, 11].includes(i));
  const slid = labelsAnswer({ labels: described.map((i, at) => [at + 1, about(i)]) });
  const good = labelsAnswer({ labels: Array.from({ length: 20 }, (_, i) => [i + 1, about(i)]) });
  const run = () =>
    generateLabels({ power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore() });

  it("re-draws the whole batch, rather than topping the slid labels up", async () => {
    wire.answers.push(slid, good);
    const out = await run();

    expect(wire.calls.length).toBe(2);
    expect(wire.calls[1]!.parts.length, "a whole re-draw, not a re-ask").toBe(wire.calls[0]!.parts.length);
    expect(Object.values(out.labels)).toEqual(distinct.map((_, i) => about(i)));
  });

  it("never publishes them: slid twice, the step fails and says so", async () => {
    wire.answers.push(slid, slid);
    const err = await run().then(() => new Error("the slid labels were accepted"), (e: unknown) => e);

    expect(err).toBeInstanceOf(LabelsFailed);
    expect((err as LabelsFailed).code).toBe("shifted+shifted");
  });
});

describe("what the wider look for slid labels may not do", () => {
  const { tree, blocks } = oneSection(20);
  const distinct = blocks.map((b, i) => ({
    ...b,
    text: `This passage concerns ${WORDS[i]} and nothing else whatsoever.`,
  }));
  const about = (i: number): string => `A claim concerning ${WORDS[i]} at some length`;
  const all = Array.from({ length: 20 }, (_, i) => i);

  it("refuses a slide that starts late, though most labels are right", async () => {
    /* Twelve right, then eight for the paragraph two before. Two stored articles had this shape,
       and a share of the whole batch cannot see it. GPT Sol, code review, C3. */
    const late = labelsAnswer({ labels: all.map((i) => [i + 1, about(i < 12 ? i : i - 2)]) });
    wire.answers.push(late, late);
    const err = await generateLabels({
      power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore(),
    }).then(() => new Error("the late slide was accepted"), (e: unknown) => e);
    expect((err as LabelsFailed).code).toBe("shifted+shifted");
  });

  it("does not refuse definitions that repeat their term", async () => {
    // Ten terms, each with a short definition whose label names the term before it.
    const pairs = blocks.map((b, i) => ({
      ...b,
      text: i % 2 === 0 ? `${WORDS[i]} ${WORDS[i + 1]}` : `See plate ${i}.`,
    }));
    const label = (i: number): string => `${WORDS[i - (i % 2)]} ${WORDS[i - (i % 2) + 1]}${i % 2 ? " shown" : ""}`;
    wire.answers.push(labelsAnswer({ labels: all.map((i) => [i + 1, label(i)]) }));
    const run = await generateLabels({ power: "standard", tree, blocks: pairs, slug: "test", checkpoints: nullCheckpointStore() });
    expect(Object.keys(run.labels).length).toBe(20);
  });

  it("does not publish the same displaced tail after a redraw", async () => {
    const first = all.slice(0, 16).map((i) => [i + 1, about(i + 1)]);
    const second = all.map((i) => [i + 1, about(i >= 8 && i < 16 ? i + 1 : i)]);
    wire.answers.push(labelsAnswer({ labels: first }), labelsAnswer({ labels: second }));
    await expect(generateLabels({
      power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore(),
    })).rejects.toThrow(/lost its place/);
  });

  it("does not count the same boilerplate as twelve separate destinations on a re-ask", async () => {
    const section = oneSection(48);
    const rows = section.blocks.map((b, i) => ({
      ...b,
      text: ["Revenue", "US 37", "UK 42", "FR 38"][i % 4]!,
    }));
    const labels = rows.map((_, i) => [
      i + 1,
      ["The figures show how much came in", "The US brought in 37 this quarter",
        "UK revenue came to 42 this quarter", "The FR total was 38 this quarter"][i % 4],
    ]);
    wire.answers.push(labelsAnswer({ labels: labels.filter(([n]) => n !== 3) }), labelsAnswer({ labels }));
    const result = await generateLabels({
      power: "standard", tree: section.tree, blocks: rows, slug: "test", checkpoints: nullCheckpointStore(),
    });
    expect(wire.calls[1]!.parts.length).toBe(3);
    expect(result.labels[rows[2]!.id]).toBe(labels[2]![1]);
  });

  it("does not lend its evidence to accepting a gap", async () => {
    /* Eleven good labels, four written for the paragraph two before (too short a run to refuse),
       four that match nothing, one never written. One paragraph either side there are eleven votes,
       so the gap is refused as uncheckable. Counting the wider votes would make fifteen, and
       publish the four. GPT Sol, plan review, F1. */
    const label = (i: number): string => (i < 11 ? about(i) : i < 15 ? about(i - 2) : "Unrelated prattle");
    wire.answers.push(labelsAnswer({ labels: all.slice(0, 19).map((i) => [i + 1, label(i)]) }));
    wire.answers.push(labelsAnswer({ labels: [] }));

    await expect(
      generateLabels({ power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore() }),
    ).rejects.toThrow(/could not be checked for a displacement/);
  });

  it("does not take one label out of a re-ask that rewrote the section displaced", async () => {
    /* Asked for paragraph 7, it wrote all twenty, one paragraph out. Its "7" is paragraph 8's, and
       nineteen good labels would outvote it. GPT Sol, plan review, F2. */
    wire.answers.push(labelsAnswer({ labels: all.filter((i) => i !== 6).map((i) => [i + 1, about(i)]) }));
    wire.answers.push(labelsAnswer({ labels: all.slice(0, 19).map((i) => [i + 1, about(i + 1)]) }));

    const err = await generateLabels({
      power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore(),
    }).then(() => new Error("the displaced label was accepted"), (e: unknown) => e);
    expect((err as LabelsFailed).code).toBe("short+shifted");
  });

  it("still takes the label from a re-ask that rewrote the section properly", async () => {
    wire.answers.push(labelsAnswer({ labels: all.filter((i) => i !== 6).map((i) => [i + 1, about(i)]) }));
    wire.answers.push(labelsAnswer({ labels: all.map((i) => [i + 1, `${about(i)}, again`]) }));

    const run = await generateLabels({ power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore() });
    expect(run.labels[distinct[6]!.id]).toMatch(/again/);
    expect(run.labels[distinct[5]!.id]).not.toMatch(/again/);
  });

  it("does not refuse short rows that borrow their heading's word", async () => {
    /* Twelve rows of figures under two headings, each label naming what the heading names. Every
       row matches its heading better than itself, and none of it is out of place. The first answer
       is also short, so the same rows are judged on their own. GPT Sol, plan review, F3. */
    const codes = ["UK", "US", "FR", "DE", "ES", "IT"];
    const rows = [0, 1].flatMap((g) => ["Revenue", ...codes.map((c, k) => `${c} ${40 + g + k}`)]);
    const mixed = blocks.map((b, i) =>
      i < 14 ? { ...b, ...(i % 7 === 0 ? { tag: "h2" } : {}), text: rows[i]! } : distinct[i]!,
    );
    const label = (i: number): string => (i < 14 ? `${rows[i]} is what revenue came to` : about(i));
    wire.answers.push(labelsAnswer({ labels: all.slice(0, 14).map((i) => [i + 1, label(i)]) }));
    wire.answers.push(labelsAnswer({ labels: all.slice(14).map((i) => [i + 1, label(i)]) }));

    const run = await generateLabels({ power: "standard", tree, blocks: mixed, slug: "test", checkpoints: nullCheckpointStore() });
    expect(wire.calls[1]!.parts.length, "a re-ask for the gap, not a re-draw").toBe(3);
    expect(Object.keys(run.labels).length).toBe(20);
  });

  it("recognises the headings of short rows even before the missing headings are re-asked for", async () => {
    const headings = ["Revenue", "Profit", "Exports", "Imports", "Expenses"];
    const mixed = distinct.map((b, i) => {
      if (i >= 10) return b;
      return i % 2 === 0
        ? { ...b, tag: "h2", text: headings[i / 2]! }
        : { ...b, text: `UK ${40 + i}` };
    });
    const labels = mixed.flatMap((_, i) => {
      if (i >= 10) return [[i + 1, about(i)]];
      if (i % 2 === 0) return [];
      return [[i + 1, `${headings[(i - 1) / 2]} in the UK came to ${40 + i}`]];
    });
    wire.answers.push(
      labelsAnswer({ labels }),
      labelsAnswer({ labels: headings.map((heading, i) => [2 * i + 1, heading]) }),
    );
    const result = await generateLabels({
      power: "standard", tree, blocks: mixed, slug: "test", checkpoints: nullCheckpointStore(),
    });
    expect(wire.calls[1]!.parts.length).toBe(3);
    expect(Object.keys(result.labels)).toHaveLength(20);
  });

  it("recognises terms already labelled on the first draw when asking again for definitions", async () => {
    const mixed = distinct.map((b, i) =>
      i < 10 && i % 2 === 1 ? { ...b, text: `Fig. ${i}.` } : b,
    );
    const definitions = all.filter((i) => i < 10 && i % 2 === 1);
    wire.answers.push(
      labelsAnswer({ labels: all.filter((i) => !definitions.includes(i)).map((i) => [i + 1, about(i)]) }),
      labelsAnswer({ labels: definitions.map((i) => [i + 1, `See plate ${i} for the ${WORDS[i - 1]}`]) }),
    );
    const result = await generateLabels({
      power: "standard", tree, blocks: mixed, slug: "test", checkpoints: nullCheckpointStore(),
    });
    expect(result.labels[mixed[1]!.id]).toBe("See plate 1 for the zebra");
  });
});

describe("an answer with one malformed pair", () => {
  /** A whole, good answer for 1…n, with paragraph 4's pair replaced by `bad`. */
  function withBadPair(n: number, bad: unknown[]): string {
    const labels: unknown[] = Array.from({ length: n }, (_, i) => [
      i + 1,
      `A claim about paragraph ${i + 1}, said at a workable length`,
    ]);
    labels.splice(3, 1, ...bad);
    return labelsAnswer({ labels });
  }

  /* **Declining a paragraph**: a label that is empty or not text. The same
     event as leaving the pair out, so the same answer — a re-ask naming it. */
  const declined: [string, unknown[]][] = [
    ["an empty label", [[4, ""]]],
    ["a whitespace label", [[4, "   "]]],
    ["a label that is not text", [[4, null]]],
  ];

  for (const [what, bad] of declined) {
    it(`re-asks for the paragraph with ${what}, rather than failing the step`, async () => {
      const { tree, blocks } = oneSection(58);
      wire.answers.push(withBadPair(58, bad));
      wire.answers.push(answering([4], "A repaired claim about paragraph"));

      const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

      expect(wire.calls.length).toBe(2);
      expect(wire.calls[1]!.parts.join("\n")).toMatch(/paragraph 4\b/);
      expect(Object.keys(run.labels).length).toBe(58);
      expect(run.labels[blocks[3]!.id]).toContain("A repaired claim");
      expect(run.dropped).toEqual([]);
    });
  }

  it("accepts an empty label given twice as a drop, like an omission given twice", async () => {
    // The likeliest production shape: a PDF fragment the prompt makes
    // unlabellable, answered with "" instead of by leaving it out.
    const { tree, blocks } = oneSection(58);
    wire.answers.push(withBadPair(58, [[4, ""]]));
    wire.answers.push(labelsAnswer({ labels: [[4, ""]] }));

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(run.dropped).toEqual([blocks[3]!.id]);
    expect(Object.keys(run.labels).length).toBe(57);
  });

  it("still shift-checks what it keeps around an empty label", async () => {
    /* The shortfall route skips `runBatch`'s own shift check and relies on
       `repairShortfall` checking the merged set. An empty label must not be a
       way round that. Nineteen labels each written for the paragraph after. */
    const { tree, blocks } = oneSection(20);
    const distinct = blocks.map((b, i) => ({
      ...b,
      text: `This passage concerns ${WORDS[i]} and nothing else whatsoever.`,
    }));
    const displaced = (n: number): string =>
      `A claim concerning ${WORDS[n] ?? "afterwards"} at some length`;
    wire.answers.push(
      labelsAnswer({
        labels: Array.from({ length: 20 }, (_, i) => i + 1).map((n) => [n, n === 7 ? "" : displaced(n)]),
      }),
    );
    wire.answers.push(labelsAnswer({ labels: [[7, displaced(7)]] }));

    await expect(
      generateLabels({ power: "standard", tree, blocks: distinct, slug: "test", checkpoints: nullCheckpointStore() }),
    ).rejects.toThrow(/match the paragraph after it/);
  });

  it("re-draws when an empty label carries a paragraph number nobody asked for", async () => {
    /* `[999, ""]` is an answer written for some other batch, and `parseLabels`
       refuses that whole — its in-range half would be a guess. Skipping the pair
       for its empty label must not lose the number. GPT Sol, plan review,
       finding 1. */
    const { tree, blocks } = oneSection(12);
    wire.answers.push(
      labelsAnswer({ labels: [...JSON.parse(allBut(12, [])).labels, [999, ""]] }),
    );
    wire.answers.push(allBut(12, []));

    const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

    expect(wire.calls.length).toBe(2);
    expect(wire.calls[1]!.maxTokens, "a whole re-draw, not a re-ask").toBeGreaterThan(
      wire.calls[0]!.maxTokens,
    );
    expect(Object.keys(run.labels).length).toBe(12);
  });

  /* **Losing the format**: these say nothing about any one paragraph, so they
     must not reach `acceptGap`'s "the model would not write this one". A whole
     re-draw, as for a truncation. GPT Sol, plan review, finding 2. */
  const broken: [string, unknown[]][] = [
    ["the ordinal given twice", [[4, "One claim about it"], [4, "Another claim about it"]]],
    ["the ordinal given three times", [[4, "One"], [4, "Two"], [4, "Three"]]],
    ["an ordinal that is a string", [["4", "A claim about paragraph four"]]],
    ["an entry that is not a pair", [[4, "A claim", "and a stray third element"]]],
  ];
  const wholeFaults: [string, string][] = [
    ...broken.map(([what, bad]): [string, string] => [what, withBadPair(12, bad)]),
    ["labels that are not a list", labelsAnswer({ labels: { "1": "a claim" } })],
    ["an answer that is null", "null"],
    ["an answer that is not JSON", "I could not label these paragraphs."],
  ];
  for (const [what, answer] of wholeFaults) {
    it(`re-draws the whole batch for ${what}`, async () => {
      const { tree, blocks } = oneSection(12);
      wire.answers.push(answer);
      wire.answers.push(allBut(12, []));

      const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() });

      expect(wire.calls.length).toBe(2);
      expect(wire.calls[1]!.maxTokens).toBeGreaterThan(wire.calls[0]!.maxTokens);
      expect(Object.keys(run.labels).length).toBe(12);
    });
  }

  it("never forgives a format fault as a drop, however small the gap", async () => {
    // Fifty-eight blocks: one label of slack, and this would fit inside it.
    const { tree, blocks } = oneSection(58);
    const dupe = [[4, "One claim about it"], [4, "Another claim about it"]];
    wire.answers.push(withBadPair(58, dupe));
    wire.answers.push(withBadPair(58, dupe));

    await expect(
      generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() }),
    ).rejects.toBeInstanceOf(LabelsFailed);
  });

  const badRepairs: [what: string, answer: string, code: string][] = [
    ["an entry that is not a pair", labelsAnswer({ labels: ["paragraph 4"] }), "malformed-pair(not-a-pair:1)"],
    ["a non-integer ordinal", labelsAnswer({ labels: [["4", "A claim"]] }), "malformed-pair(not-an-integer:1)"],
    [
      "a repeated ordinal",
      labelsAnswer({ labels: [[4, "One claim"], [4, "Another claim"]] }),
      "malformed-pair(twice:1)",
    ],
    ["an out-of-range ordinal", labelsAnswer({ labels: [[999, ""]] }), "out-of-range"],
  ];

  for (const [what, answer, code] of badRepairs) {
    it(`does not forgive ${what} on the re-ask as the original one-label gap`, async () => {
      /* This is the route `parseShortfall` takes, rather than the first-draw
         route above. If the bad pair were converted into a shortfall, the 57
         good labels from the first answer would clear the displacement check
         and `acceptGap` would publish them with paragraph 4 dropped. */
      const { tree, blocks } = oneSection(58);
      wire.answers.push(allBut(58, [4]));
      wire.answers.push(answer);

      const err = await generateLabels({
        power: "standard",
        tree,
        blocks,
        slug: "test",
        checkpoints: nullCheckpointStore(),
      }).then(
        () => new Error("the format fault was accepted as a gap"),
        (caught: unknown) => caught,
      );

      expect(err).toBeInstanceOf(LabelsFailed);
      expect((err as LabelsFailed).code).toBe(`short+${code}`);
    });
  }
});

/**
 * **What Sentry is told when the step does fail.** SPIDERYARN-READING2-43 read
 * `Error: Error` and nothing else: every message here is free text, and Sentry
 * withholds free text on purpose (`authored` in src/monitoring-scrub.ts). So the
 * terminal error carries a name and a `code` from a closed set, which
 * `sanitise` forwards as a tag — `MalformedJson`'s precedent in
 * src/parse-json.ts.
 */
describe("the error the step fails with", () => {
  async function failure(): Promise<unknown> {
    const { tree, blocks } = oneSection(12);
    return generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() }).then(
      () => new Error("it did not throw at all"),
      (err: unknown) => err,
    );
  }

  it("names both attempts' faults in a code Sentry forwards", async () => {
    wire.answers.push(labelsAnswer({ labels: "no" }));
    wire.answers.push("TRUNCATED");

    const err = await failure();
    expect(err).toBeInstanceOf(LabelsFailed);
    expect((err as LabelsFailed).code).toBe("not-a-list+truncated");

    const { error, withheld, props } = sanitise(err);
    expect(withheld, "the message is still free text, and still withheld").toBe(true);
    expect(error.name).toBe("LabelsFailed");
    expect(props.code).toBe("not-a-list+truncated");
  });

  it("says which format faults there were, and how many", async () => {
    // What QR could not say. Twelve string numbers, then a repeat and an entry that is not a pair.
    wire.answers.push(labelsAnswer({ labels: Array.from({ length: 12 }, (_, i) => [String(i + 1), "A claim"]) }));
    wire.answers.push(labelsAnswer({ labels: [[1, "One"], [1, "Two"], "three"] }));

    const err = await failure();
    expect(sanitise(err).props.code).toBe(
      "malformed-pair(not-an-integer:12)+malformed-pair(not-a-pair:1,twice:1)",
    );
  });

  it("names a shortfall that stayed short past the budget", async () => {
    // Twelve blocks, nine missing twice: well past what a batch may lose.
    wire.answers.push(answering([1, 2, 3]));
    wire.answers.push(answering([4]));

    const err = await failure();
    expect(err).toBeInstanceOf(LabelsFailed);
    expect((err as LabelsFailed).code).toBe("short+short");
  });

  it("never carries a label the model wrote, in the message or the code", async () => {
    const secret = "ARTICLE_SENTINEL private prose";
    wire.answers.push(labelsAnswer({ labels: [[1, secret], [1, secret]] }));
    wire.answers.push(labelsAnswer({ labels: [[1, secret], [1, secret]] }));

    const err = await failure();
    expect(err).toBeInstanceOf(LabelsFailed);
    expect((err as Error).message).not.toContain("ARTICLE_SENTINEL");
    expect((err as LabelsFailed).code).not.toContain("ARTICLE_SENTINEL");
  });
});

describe("an abort while a batch is being attempted", () => {
  for (const attempt of ["first", "second"] as const) {
    it(`rethrows the ${attempt}-attempt abort itself`, async () => {
      const { tree, blocks } = oneSection(12);
      const controller = new AbortController();
      const abort = new Error(`abort during the ${attempt} attempt`);
      const realAborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")!.get!;
      let reportAborted = false;
      const aborted = vi
        .spyOn(AbortSignal.prototype, "aborted", "get")
        .mockImplementation(function (this: AbortSignal): boolean {
          return reportAborted || (realAborted.call(this) as boolean);
        });
      const fail = {
        fail: (): never => {
          /* Report `signal.aborted` without firing the abort event: `p-queue`
             otherwise wins the rejection race with `signal.reason`, masking
             whether the labels catch rethrew this error or wrapped it. */
          reportAborted = true;
          throw abort;
        },
      };
      if (attempt === "first") wire.answers.push(fail);
      else wire.answers.push(labelsAnswer({ labels: "no" }), fail);

      let err: unknown;
      try {
        err = await generateLabels({
          power: "standard",
          tree,
          blocks,
          slug: "test",
          checkpoints: nullCheckpointStore(),
          signal: controller.signal,
        }).then(
          () => new Error("the aborted run completed"),
          (caught: unknown) => caught,
        );
      } finally {
        aborted.mockRestore();
      }

      expect(err).toBe(abort);
      expect(err).not.toBeInstanceOf(LabelsFailed);
    });
  }
});
