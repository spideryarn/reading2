/**
 * `planBatches` and `parseLabels` — the two places the label split can go wrong
 * without anything throwing.
 *
 * The design's whole claim is that labels can be written in separate calls
 * without becoming incoherent, and that claim rests on one rule: every leaf
 * under one lowest-level parent goes in the same call while its packed batch
 * is askable, because a label's job is to tell its paragraph apart from its
 * *neighbours*. A batching bug that split a
 * sibling set would not fail anything — it would produce a complete, valid tree
 * whose labels were subtly worse in a way only a reader would notice. That is
 * docs/reusable/silent-success.md, and it is what most of this file is about.
 *
 * The other half is the wire format. `parseLabels` refuses anything but the
 * exact set of paragraph numbers it asked for, because the two obvious formats
 * both fail silently: a map keyed by block id loses duplicates to `JSON.parse`,
 * and a bare array shifts every later label onto the wrong paragraph when one
 * entry is dropped.
 *
 * Deterministic — no network, no model. docs/project/testing.md.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { APIError } from "@anthropic-ai/sdk";
import PQueue from "p-queue";
import { beforeEach, describe, expect, it } from "vitest";
import {
  allOrStop,
  assertEveryBlockLabelled,
  BatchIncomplete,
  LabelsFailed,
  batchFingerprint,
  contentWords,
  coversExactly,
  detectShift,
  generateLabels,
  isHeading,
  LABEL_RETRY_HEADROOM,
  labelCallBudget,
  MAX_BATCH,
  mergeLabels,
  MIN_BATCH,
  oversizedSets,
  parseLabels,
  planBatches,
  prefixIsCacheable,
  batchParts,
  renderBatch,
  renderOutline,
  structureHash,
  unaskableBatches,
  usableEntry,
} from "../src/labels.js";
import { isStructural } from "../src/block-policy.js";
import { isSupplementNode } from "../src/supplement.js";
import { TooLongForOnePass } from "../src/token-budget.js";
import { anthropicCallFailed } from "../src/anthropic-call.js";
import { failureKindOf, readerFailureOf } from "../src/job-failure.js";
import type { Batch } from "../src/labels.js";
import { nullCheckpointStore, type CheckpointStore } from "../src/store/checkpoints.js";
import { labelsAnswer } from "./helpers/labels-wire.js";
import { memoryCheckpoints, type MemoryCheckpoints } from "./helpers/memory-checkpoints.js";
import { hashBlocks } from "../src/source-hash.js";
import type { Block, NodeId, Tree, TreeNode } from "../src/types.js";

/** The committed fixture, for the checks that need real prose rather than made-up prose. */
function read<T>(file: string): T {
  return JSON.parse(readFileSync(path.join(import.meta.dirname, "..", file), "utf8")) as T;
}

function block(i: number, gistable = true): Block {
  const id = `spya-${String(i).padStart(6, "0")}`;
  return {
    id,
    tag: "p",
    kind: gistable ? "text" : "media",
    text: `Paragraph ${i} says something about the matter at hand.`,
    words: 9,
    html: `<p id="${id}">Paragraph ${i}</p>`,
    gistable,
  };
}

/**
 * A tree of `sections` sections, each holding `per` blocks, under one root.
 * Shaped the way `buildTree` shapes one: a node's children are either all
 * internal or all leaves, never mixed.
 */
function fixture(sections: number, per: number, nonGistable: number[] = []): { tree: Tree; blocks: Block[] } {
  const total = sections * per;
  const blocks = Array.from({ length: total }, (_, i) => block(i, !nonGistable.includes(i)));
  const nodes: Record<NodeId, TreeNode> = {};
  let n = 0;
  const nextId = (): NodeId => `n${String(++n).padStart(4, "0")}`;

  const rootId = nextId();
  const sectionIds: NodeId[] = [];

  for (let s = 0; s < sections; s++) {
    const sectionId = nextId();
    const from = s * per;
    const to = from + per - 1;
    const leafIds: NodeId[] = [];
    for (let i = from; i <= to; i++) {
      const leafId = nextId();
      nodes[leafId] = {
        id: leafId,
        depth: 2,
        parent: sectionId,
        children: [],
        range: [blocks[i]!.id, blocks[i]!.id],
        title: "",
      };
      leafIds.push(leafId);
    }
    nodes[sectionId] = {
      id: sectionId,
      depth: 1,
      parent: rootId,
      children: leafIds,
      range: [blocks[from]!.id, blocks[to]!.id],
      title: `Section ${s}`,
      gist: `Section ${s} argues something.`,
    };
    sectionIds.push(sectionId);
  }

  nodes[rootId] = {
    id: rootId,
    depth: 0,
    parent: null,
    children: sectionIds,
    range: [blocks[0]!.id, blocks[total - 1]!.id],
    title: "Whole piece",
    gist: "The article argues something.",
  };

  return { tree: { version: "test", generator: "test", slug: "test", rootId, nodes }, blocks };
}

/**
 * Move the last paragraph of section 0 into section 1, and change nothing else.
 *
 * The point of this helper is what it does *not* touch: every title, every gist
 * and every block stays exactly as it was, so the outline the model is shown,
 * the section preamble and the numbered paragraphs are all byte-identical. Only
 * the sibling grouping moves — which is the one thing this whole stage rests on,
 * and the one thing the rendered prompt never states.
 */
function withMovedBoundary(tree: Tree, blocks: Block[]): Tree {
  const root = tree.nodes[tree.rootId]!;
  const [firstId, secondId] = root.children as [NodeId, NodeId];
  const first = tree.nodes[firstId]!;
  const second = tree.nodes[secondId]!;
  const moved = first.children[first.children.length - 1]!;
  const nodes = { ...tree.nodes };
  nodes[firstId] = {
    ...first,
    children: first.children.slice(0, -1),
    range: [first.range[0], tree.nodes[first.children[first.children.length - 2]!]!.range[1]],
  };
  nodes[secondId] = {
    ...second,
    children: [moved, ...second.children],
    range: [tree.nodes[moved]!.range[0], second.range[1]],
  };
  nodes[moved] = { ...tree.nodes[moved]!, parent: secondId };
  void blocks;
  return { ...tree, nodes };
}

describe("planBatches", () => {
  it("puts every gistable block in exactly one batch", () => {
    // The failure this catches is a block in none — which would surface as a
    // paragraph with no sidebar row and nothing anywhere saying why.
    const { tree, blocks } = fixture(20, 7);
    const batches = planBatches(tree, blocks);
    const seen = batches.flatMap((b) => b.blocks.map((x) => x.id));
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.sort()).toEqual(blocks.map((b) => b.id).sort());
  });

  it("keeps sibling sets whole when the packed batches are askable", () => {
    // Sections of 7 against a 40-block target: the packing must round to whole
    // sections rather than cutting one at 40.
    const { tree, blocks } = fixture(20, 7);
    const batches = planBatches(tree, blocks);
    for (const batch of batches) {
      for (const set of batch.sets) {
        const ids = new Set(batch.blocks.map((b) => b.id));
        for (const b of set.blocks) expect(ids.has(b.id)).toBe(true);
      }
    }
    // And every section appears in exactly one batch.
    /* **Narrowed on 2026-10-06, by name: this holds when the packed batches
       can be asked, which is every batch here.** A section in a batch that
       would be refused is planned as windows that share its node id, so "one
       set per parent" is no longer true of every plan. What stays true of all
       of them is asked below, in "a section too long for one labels call". */
    const sets = batches.flatMap((b) => b.sets.map((s) => s.nodeId));
    expect(new Set(sets).size).toBe(sets.length);
  });

  it("keeps blocks in document order, within a batch and across them", () => {
    // Order is what makes an ordinal mean anything, and what makes the eval's
    // adjacency test meaningful. A reordering here would be invisible.
    const { tree, blocks } = fixture(15, 6);
    const index = new Map(blocks.map((b, i) => [b.id, i]));
    const flat = planBatches(tree, blocks).flatMap((b) => b.blocks.map((x) => index.get(x.id)!));
    expect(flat).toEqual([...flat].sort((a, b) => a - b));
  });

  it("leaves non-gistable blocks out — they get no label", () => {
    const { tree, blocks } = fixture(10, 6, [3, 4, 20]);
    const seen = planBatches(tree, blocks).flatMap((b) => b.blocks.map((x) => x.id));
    expect(seen).not.toContain(blocks[3]!.id);
    expect(seen).not.toContain(blocks[20]!.id);
    expect(seen.length).toBe(blocks.filter((b) => b.gistable).length);
  });

  /**
   * **And leaves footnotes out, which `gistable` cannot say.**
   *
   * A footnote is a paragraph of prose, so the splitter calls it `gistable:
   * true` and it was being bought a nav label like any other — 41 of gwern's
   * 175 and 121 of wikipedia's 335, a third of the labelling bill spent writing
   * navigation for rows nobody navigates to. `isStructural` is what refuses
   * them, and `assertCoversEveryBlock` inside `planBatches` throws if the two
   * halves of this move apart, which is why they had to move together.
   */
  it("leaves footnotes out, and does not then complain that they are missing", () => {
    const { tree, blocks } = fixture(10, 6);
    for (const i of [7, 8, 9]) {
      blocks[i]!.role = "footnote";
      blocks[i]!.treatment = "supplement";
    }
    const seen = planBatches(tree, blocks).flatMap((b) => b.blocks.map((x) => x.id));
    expect(seen).not.toContain(blocks[7]!.id);
    expect(seen.length).toBe(blocks.length - 3);
  });

  it("still labels a body block that happens to sit beside them", () => {
    /* The control. Without it the case above passes on a predicate that returns
       false for everything, which would empty every batch and label nothing. */
    const { tree, blocks } = fixture(10, 6);
    blocks[7]!.role = "footnote";
    blocks[7]!.treatment = "supplement";
    const seen = planBatches(tree, blocks).flatMap((b) => b.blocks.map((x) => x.id));
    expect(seen).toContain(blocks[6]!.id);
    expect(seen).toContain(blocks[8]!.id);
  });

  it("actually fills a batch to the cap it is given", () => {
    // This test used to assert `<= 30` against sets of 5 under a min of 20 — a
    // bound that could never bind, because the packing closed at the minimum
    // first. It passed on an invariant it did not exercise, which is how the
    // 40-80 range this file documented came out as a flat 40 in practice.
    // Sets of 5 under a cap of 30 must now give batches of exactly 30.
    const { tree, blocks } = fixture(30, 5);
    const batches = planBatches(tree, blocks, { max: 30 });
    for (const batch of batches.slice(0, -1)) expect(batch.blocks.length).toBe(30);
    expect(batches.length).toBe(5);
  });

  /**
   * **No batch may be too small for the guard that decides whether to keep it.**
   *
   * `acceptGap` only leaves a paragraph bare if `detectShift` could vote on what
   * it would keep, and that needs `MIN_SHIFT_EVIDENCE` labels. A batch under
   * `MIN_BATCH` therefore cannot both spend its drop budget and be checked — so
   * before this, a short tail batch containing one unlabellable fragment failed
   * the whole article rather than losing one row. Measured on the fourteen
   * articles on this machine, 4 of 31 batches came out under the floor, on three
   * of the articles: tails of 11, 4 and 4. Not an exotic shape.
   *
   * Sets of 6 under the default cap of 60 give 60 + 60 + 6 — a tail of one
   * section, which is what a real article's last section looks like.
   */
  it("does not emit a batch too small to be shift-checked, and merges the tail instead", () => {
    const { tree, blocks } = fixture(21, 6);
    const sizes = planBatches(tree, blocks).map((b) => b.blocks.length);
    expect(sizes).toEqual([60, 66]);
    // The cap gives way, and by less than the floor. It already gives way to an
    // oversized sibling set; this is the second thing it gives way to.
    expect(sizes.at(-1)! - 60).toBeLessThan(13);
  });

  it("leaves a whole article shorter than the floor as one small batch", () => {
    /* The one case merging cannot reach: there is no neighbour. It stays a
       single short batch rather than being refused here, because refusing an
       article at the planning stage would be a fatal failure for a piece that
       will very probably label fine — and if it does drop a label,
       `assertInsideCoverageFloor` refuses it anyway, since one label of a
       sub-twenty-block article is already past the 5% the article may lose. */
    const { tree, blocks } = fixture(2, 4);
    const sizes = planBatches(tree, blocks).map((b) => b.blocks.length);
    expect(sizes).toEqual([8]);
  });

  it("still fills batches to the cap rather than to the floor", () => {
    /* **The control for the bug this file has already had once.** The removed
       minimum closed a batch *as soon as* it reached the minimum, so every batch
       came out at about the minimum and the cap could never fire. `MIN_BATCH`
       must never cause a close, only withhold one — and the difference between
       those two is invisible in the name and visible here: sets of 7 must still
       pack to the high fifties, not to thirteen. */
    const { tree, blocks } = fixture(30, 7);
    const sizes = planBatches(tree, blocks).map((b) => b.blocks.length);
    for (const n of sizes) expect(n).toBeGreaterThan(40);
  });

  it("gives an oversized section a call to itself rather than cutting it", () => {
    // The cap is a preference; the sibling rule is not. A 30-block section under
    // a max of 20 must survive whole.
    const { tree, blocks } = fixture(3, 30);
    const batches = planBatches(tree, blocks, { max: 20 });
    expect(batches).toHaveLength(3);
    for (const batch of batches) expect(batch.blocks).toHaveLength(30);
  });

  it("records where each sibling set starts, so the eval has its control", () => {
    // The seam test compares call boundaries against sibling-set boundaries
    // *inside* a call. Without setStarts there is no fair comparison to make.
    const { tree, blocks } = fixture(12, 7);
    for (const batch of planBatches(tree, blocks)) {
      expect(batch.setStarts).toHaveLength(batch.sets.length);
      expect(batch.setStarts[0]).toBe(0);
      let at = 0;
      batch.sets.forEach((set, i) => {
        expect(batch.setStarts[i]).toBe(at);
        at += set.blocks.length;
      });
    }
  });

  it("handles an article too short to batch", () => {
    const { tree, blocks } = fixture(2, 4);
    const batches = planBatches(tree, blocks);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.blocks).toHaveLength(8);
  });

  it("returns nothing when every block is apparatus", () => {
    /* The whole-article version of the case above: a piece that is all
       bibliography buys no labels at all rather than one empty call. */
    const { tree, blocks } = fixture(3, 4);
    for (const b of blocks) {
      b.role = "footnote";
      b.treatment = "supplement";
    }
    expect(planBatches(tree, blocks)).toHaveLength(0);
  });

  it("returns nothing rather than an empty call when there is nothing to label", () => {
    const { tree, blocks } = fixture(3, 4, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(planBatches(tree, blocks)).toHaveLength(0);
  });

  it("refuses a tree whose node mixes leaf and internal children, instead of losing the leaves", () => {
    // buildTree never produces this — a node gets either the model's children
    // (all internal) or grown leaves (all leaves). But planBatches is handed a
    // tree.json off disk, and `walk` recurses straight past a mixed node's leaf
    // children without noticing.
    //
    // On the generateStructure path checkCoverage would catch the result. On
    // the second path — `npm run labels -- <dir>`, retired 2026-09-05 — nothing
    // would: the merged tree reached disk with paragraphs that have no sidebar
    // row and nothing saying why. So the check lives where every caller passes
    // through, which is what kept it right when that path was deleted.
    const { tree, blocks } = fixture(4, 6);
    const root = tree.nodes[tree.rootId]!;
    const firstSection = tree.nodes[root.children[0]!]!;
    // Graft one of the section's leaves directly onto the root, beside sections.
    const strayLeaf = firstSection.children[0]!;
    firstSection.children = firstSection.children.slice(1);
    root.children = [strayLeaf, ...root.children];
    tree.nodes[strayLeaf]!.parent = tree.rootId;

    expect(() => planBatches(tree, blocks)).toThrow(/out of every batch/);
    expect(() => planBatches(tree, blocks)).toThrow(/mix of leaves and internal nodes/);
  });
});

/**
 * Sections of the given sizes under one root, as `fixture` shapes them.
 * `headings` are document indices whose block is an `<h3>`.
 */
function sized(sizes: number[], headings: number[] = []): { tree: Tree; blocks: Block[] } {
  const total = sizes.reduce((a, b) => a + b, 0);
  const isH = new Set(headings);
  const blocks = Array.from({ length: total }, (_, i): Block =>
    isH.has(i) ? { ...block(i), tag: "h3", kind: "heading", level: 3, text: `Heading ${i}` } : block(i),
  );
  const nodes: Record<NodeId, TreeNode> = {};
  const rootId: NodeId = "n0000";
  const sectionIds: NodeId[] = [];
  let from = 0;
  sizes.forEach((size, s) => {
    const sectionId: NodeId = `s${String(s).padStart(4, "0")}`;
    const leafIds: NodeId[] = [];
    for (let i = from; i < from + size; i++) {
      const leafId: NodeId = `l${String(i).padStart(6, "0")}`;
      nodes[leafId] = { id: leafId, depth: 2, parent: sectionId, children: [], range: [blocks[i]!.id, blocks[i]!.id], title: "" };
      leafIds.push(leafId);
    }
    nodes[sectionId] = {
      id: sectionId, depth: 1, parent: rootId, children: leafIds,
      range: [blocks[from]!.id, blocks[from + size - 1]!.id],
      title: `Section ${s}`, gist: `Section ${s} argues something.`,
    };
    sectionIds.push(sectionId);
    from += size;
  });
  nodes[rootId] = {
    id: rootId, depth: 0, parent: null, children: sectionIds,
    range: [blocks[0]!.id, blocks[total - 1]!.id], title: "Whole piece", gist: "The article argues something.",
  };
  return { tree: { version: "test", generator: "test", slug: "test", rootId, nodes }, blocks };
}

/* Askable means askable twice: the re-draw of a truncated batch needs more room. */
const askable = (count: number): boolean => {
  try {
    labelCallBudget(count, LABEL_RETRY_HEADROOM);
    return true;
  } catch (err) {
    if (err instanceof TooLongForOnePass) return false;
    throw err;
  }
};

/** The most blocks one labels call may be asked for and re-drawn, from the labels step's own arithmetic. */
const MOST = ((): number => {
  let n = 1;
  while (askable(n + 1)) n++;
  return n;
})();

/**
 * The default-cap packing of `planBatches` before 2026-10-06: the control for
 * "a tree that planned fine plans exactly as it did". This copy omits the
 * configurable cap and the final coverage assertion; the fixtures are valid
 * trees. A checkpoint is keyed on a batch's sets and blocks, so a plan that
 * moved for an ordinary tree would buy every stored batch again.
 */
function planBatchesBefore(tree: Tree, blocks: Block[]): Batch[] {
  const max = MAX_BATCH;
  const min = MIN_BATCH;
  const order = new Map(blocks.map((b, i) => [b.id, i]));
  const sets: Batch["sets"] = [];
  const walk = (id: NodeId, crumb: string[]): void => {
    const node = tree.nodes[id];
    if (!node || isSupplementNode(node) || node.children.length === 0) return;
    const here = node.title ? [...crumb, node.title] : crumb;
    const children = node.children.map((c) => tree.nodes[c]).filter((c): c is TreeNode => !!c && !isSupplementNode(c));
    if (children.every((c) => c.children.length === 0)) {
      const own = children.map((c) => blocks[order.get(c.range[0]) ?? -1]).filter((b): b is Block => !!b && isStructural(b));
      if (own.length > 0) sets.push({ nodeId: id, crumb: here, ...(node.gist ? { gist: node.gist } : {}), blocks: own });
      return;
    }
    for (const child of children) walk(child.id, here);
  };
  walk(tree.rootId, []);
  sets.sort((a, b) => (order.get(a.blocks[0]!.id) ?? 0) - (order.get(b.blocks[0]!.id) ?? 0));
  const batches: Batch[] = [];
  let current: Batch["sets"] = [];
  let count = 0;
  const close = (): void => {
    if (current.length === 0) return;
    const flat = current.flatMap((s) => s.blocks);
    const setStarts: number[] = [];
    let at = 0;
    for (const s of current) {
      setStarts.push(at);
      at += s.blocks.length;
    }
    batches.push({ sets: current, blocks: flat, setStarts, span: [order.get(flat[0]!.id) ?? 0, order.get(flat.at(-1)!.id) ?? 0] });
    current = [];
    count = 0;
  };
  for (const set of sets) {
    if (count >= min && count + set.blocks.length > max) close();
    current.push(set);
    count += set.blocks.length;
  }
  close();
  const last = batches.at(-1);
  if (last && batches.length > 1 && last.blocks.length < min) {
    batches.pop();
    const before = batches.pop()!;
    current = [...before.sets, ...last.sets];
    close();
  }
  return batches;
}

/** What is true of every plan, windows or none. */
function expectSoundPlan(tree: Tree, blocks: Block[]): Batch[] {
  const batches = planBatches(tree, blocks);
  expect(batches.filter((b) => !askable(b.blocks.length)).map((b) => b.blocks.length), "unaskable batches").toEqual([]);
  expect(unaskableBatches(tree, blocks)).toEqual([]);
  /* Every block once, in document order, and each batch is exactly its sets. */
  expect(batches.flatMap((b) => b.blocks.map((x) => x.id))).toEqual(blocks.map((b) => b.id));
  for (const b of batches) expect(b.sets.flatMap((s) => s.blocks)).toEqual(b.blocks);
  return batches;
}

/**
 * **A section too long for one labels call is cut into windows by the planner,
 * and no plan holds a batch that could not be asked.** Until 2026-10-06 the
 * planner never cut a section, and the structure step threw a model's whole
 * tree away when one was this long. Plan 261005j, stage A, and review F1: the
 * promise is about the *final plan*, because the floor and the tail merge join
 * sets, so a section one call could hold became unaskable beside a short one.
 */
describe("planBatches: a section too long for one labels call", () => {
  it("the limit is where this file thinks it is", () => {
    expect(MOST).toBeGreaterThan(1000);
    expect(askable(MOST)).toBe(true);
    expect(askable(MOST + 1)).toBe(false);
    /* The first call alone would take more: the limit is the re-draw's. */
    expect(() => labelCallBudget(MOST + 1)).not.toThrow();
    expect(() => labelCallBudget(MOST + 1, LABEL_RETRY_HEADROOM)).toThrow(TooLongForOnePass);
  });

  for (const sizes of [[1, MOST], [MOST, 1], [MOST, MIN_BATCH - 1]]) {
    it(`plans only askable batches for neighbouring sections of ${sizes.join(" and ")} (review F1)`, () => {
      const { tree, blocks } = sized(sizes);
      /* The control: this arrangement was one unaskable batch. */
      expect(planBatchesBefore(tree, blocks).filter((b) => !askable(b.blocks.length))).toHaveLength(1);
      const batches = expectSoundPlan(tree, blocks);
      for (const set of batches.flatMap((b) => b.sets)) expect(set.blocks.length).toBeLessThanOrEqual(MAX_BATCH);
    });
  }

  it("cuts a lone section of 2,100 into windows of at most MAX_BATCH, each still that section", () => {
    /* Headings exactly where an even cut would end a window, and one mid-window. */
    const { tree, blocks } = sized([2100], [59, 119, 1000]);
    const batches = expectSoundPlan(tree, blocks);
    const sets = batches.flatMap((b) => b.sets);
    expect(sets.length).toBeGreaterThanOrEqual(Math.ceil(2100 / MAX_BATCH));
    for (const set of sets) {
      expect(set.blocks.length).toBeLessThanOrEqual(MAX_BATCH);
      expect(set.nodeId).toBe("s0000");
      expect(set.crumb).toEqual(["Whole piece", "Section 0"]);
      expect(set.gist).toBe("Section 0 argues something.");
      /* A heading opens the next window; it does not end this one. */
      expect(isHeading(set.blocks.at(-1)!), `a window ends on ${set.blocks.at(-1)!.text}`).toBe(false);
    }
    /* Near-equal: no window is a sliver. */
    expect(Math.min(...sets.map((s) => s.blocks.length))).toBeGreaterThan(MAX_BATCH / 2);
    /* And none is then reported as a section too big for its call. */
    expect(oversizedSets(batches)).toEqual([]);
  });

  it("survives a run of headings: a window ends on one only when it is nothing else", () => {
    const run = Array.from({ length: 150 }, (_, i) => 400 + i);
    const { tree, blocks } = sized([2100], run);
    const batches = expectSoundPlan(tree, blocks);
    const sets = batches.flatMap((b) => b.sets);
    for (const set of sets) {
      expect(set.blocks.length).toBeLessThanOrEqual(MAX_BATCH);
      if (isHeading(set.blocks.at(-1)!)) expect(set.blocks).toHaveLength(1);
    }
    /* The fixture did make the hard case: some window is one heading. */
    expect(sets.some((s) => s.blocks.length === 1)).toBe(true);
    /* And the floor still packs those: no batch is under it. */
    for (const b of batches) expect(b.blocks.length).toBeGreaterThanOrEqual(MIN_BATCH);
  });

  it("merges a short tail into the last window's batch, not into one call too long to ask", () => {
    const { tree, blocks } = sized([2100, 5]);
    const batches = expectSoundPlan(tree, blocks);
    const last = batches.at(-1)!;
    expect(last.sets.map((s) => s.nodeId)).toEqual(["s0000", "s0001"]);
    expect(last.blocks.length).toBeLessThanOrEqual(MAX_BATCH + MIN_BATCH - 1);
    for (const b of batches) expect(b.blocks.length).toBeGreaterThanOrEqual(MIN_BATCH);
  });

  it("names a section once in the prompt when two of its windows share a call", () => {
    const run = Array.from({ length: 150 }, (_, i) => 400 + i);
    const { tree, blocks } = sized([2100], run);
    const shared = planBatches(tree, blocks).find((b) => b.sets.length > 1);
    expect(shared, "the fixture put two windows in one call").toBeDefined();
    const { own } = batchParts(shared!, blocks, renderOutline(tree));
    expect(own.split("Whole piece › Section 0").length - 1).toBe(1);
  });

  it("leaves a section one call can hold as one call, exactly as before", () => {
    const { tree, blocks } = sized([MOST]);
    const batches = planBatches(tree, blocks);
    expect(batches).toEqual(planBatchesBefore(tree, blocks));
    expect(batches.map((b) => b.sets.length)).toEqual([1]);
    expect(batches[0]!.blocks).toHaveLength(MOST);
  });

  it("plans the committed real trees exactly as before", () => {
    const dirs = ["example", ...["constitution", "openai-huggingface", "todo", "noema-mythology-of-conscious-ai", "writes"]
      .map((slug) => `tests/fixtures/data-root/data/${slug}`)];
    let batchesSeen = 0;
    for (const dir of dirs) {
      const tree = read<Tree>(`${dir}/tree.json`);
      const { blocks } = read<{ blocks: Block[] }>(`${dir}/blocks.json`);
      const before = planBatchesBefore(tree, blocks);
      batchesSeen += before.length;
      expect(planBatches(tree, blocks), dir).toEqual(before);
    }
    expect(batchesSeen).toBeGreaterThan(5);
  });

  it("holds over many arrangements: askable always, and unchanged wherever the old plan was askable", () => {
    /* mulberry32, seeded: the same arrangements every run. */
    let seed = 0x5eed;
    const random = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const between = (lo: number, hi: number): number => lo + Math.floor(random() * (hi - lo + 1));
    const size = (): number => {
      const kind = random();
      if (kind < 0.45) return between(1, MIN_BATCH + 2);
      if (kind < 0.7) return between(MIN_BATCH, 3 * MAX_BATCH);
      if (kind < 0.85) return between(MOST - MIN_BATCH, MOST);
      return between(MOST + 1, MOST + 200);
    };
    let same = 0;
    let rescued = 0;
    for (let round = 0; round < 60; round++) {
      const sizes = Array.from({ length: between(1, 7) }, size);
      const total = sizes.reduce((a, b) => a + b, 0);
      const headings = Array.from({ length: between(0, 40) }, () => between(0, total - 1));
      const { tree, blocks } = sized(sizes, headings);
      const before = planBatchesBefore(tree, blocks);
      const batches = expectSoundPlan(tree, blocks);
      if (before.every((b) => askable(b.blocks.length))) {
        expect(batches, `sizes ${sizes.join(",")}`).toEqual(before);
        same++;
      } else {
        rescued++;
      }
    }
    /* Both halves were exercised. */
    expect(same).toBeGreaterThan(10);
    expect(rescued).toBeGreaterThan(10);
  });
});

describe("renderBatch", () => {
  const { tree, blocks } = fixture(10, 6);
  const batch = planBatches(tree, blocks)[0]!;
  const rendered = renderBatch(batch, blocks, renderOutline(tree));

  it("numbers exactly the blocks it wants labelled, from 1", () => {
    expect(rendered).toContain("[1] <p>");
    expect(rendered).toContain(`[${batch.blocks.length}] <p>`);
    expect(rendered).not.toContain(`[${batch.blocks.length + 1}] <p>`);
  });

  it("carries no block ids into the prompt — ordinals are call-local", () => {
    // The mapping back to stable ids happens in code. An id in the prompt is an
    // invitation for the model to echo one, which is the failure `parseLabels`
    // exists to make impossible.
    for (const b of batch.blocks) expect(rendered).not.toContain(b.id);
  });

  it("marks surrounding blocks as context so they are not labelled", () => {
    /* This test was vacuous and passed anyway. The fixture makes exactly 60
       gistable blocks, which after the batch cap moved to 60 is a single batch,
       so `planBatches(...)[1]` was undefined and the early return skipped the
       assertion — while the assertion itself still expected `[CONTEXT]`, which
       the implementation had stopped emitting for in-span blocks. A test that
       exercises nothing is worse than no test, because it reads as coverage.
       Caught by GPT-5.6-sol, 2026-08-26.

       So: build a second batch deliberately rather than hoping one exists, and
       assert on the batch that actually has an article before it. */
    const { tree: t, blocks: bs } = fixture(6, 10);
    const batches = planBatches(t, bs, { max: 20 });
    expect(batches.length).toBeGreaterThan(1);
    const second = batches[1]!;
    const rendered = renderBatch(second, bs, "");
    expect(rendered).toContain("[CONTEXT]");
    // And exactly one on each side, not a window that quietly grew.
    expect(rendered.match(/\[CONTEXT\]/g)).toHaveLength(2);
  });

  it("calls a non-gistable block inside its span NOT-GISTABLE", () => {
    const { tree: t, blocks: bs } = fixture(4, 10, [5]);
    const batch = planBatches(t, bs, { max: 20 })[0]!;
    expect(renderBatch(batch, bs, "")).toContain("NOT-GISTABLE");
  });

  it("calls a gistable block inside its span but not in the batch OTHER-SECTION", () => {
    /* The batch is built by hand, and deliberately so. `planBatches` packs
       *consecutive* sibling sets, so every gistable block between a batch's
       first and last is in that batch — which makes OTHER-SECTION unreachable
       through the planner today. It is kept because the alternative is worse:
       the marker used to be chosen from position alone, which announced such a
       block to the model as NOT-GISTABLE, a lie that produced no error
       anywhere. If the packing ever stops being contiguous, this is what stops
       that lie coming back silently.

       Constructing the case directly is the honest way to test a defensive
       branch. Going through `planBatches` and asserting on whatever came out
       would be the vacuous test above, written again. */
    const { blocks: bs } = fixture(1, 10);
    const gap: Batch = {
      sets: [],
      blocks: [bs[0]!, bs[1]!, bs[4]!],
      setStarts: [0],
      span: [0, 4],
    };
    const rendered = renderBatch(gap, bs, "");
    expect(rendered).toContain("[OTHER-SECTION]");
    expect(rendered).not.toContain("NOT-GISTABLE");
    // Blocks 2 and 3 are the skipped ones, and they are the only two.
    expect(rendered.match(/\[OTHER-SECTION\]/g)).toHaveLength(2);
  });

  it("tells the batch where it sits in the article", () => {
    expect(rendered).toContain("Section 0");
    expect(rendered).toContain("THE ARTICLE'S OUTLINE");
  });

  it("says HEADING out loud rather than leaving it to the tag", () => {
    // Regression. The first live run of this stage came back with
    // "Title: The Mythology Of Conscious AI" and "Heading: The Temptations Of
    // Conscious AI" — the rule says a heading's label is its own text copied
    // exactly, and `<h1>` alone was not enough of a signal, so the model
    // labelled the heading instead of quoting it. Nothing threw: the labels were
    // the right length, in the right place, and wrong.
    const withHeading = [
      { ...block(0), tag: "h2", text: "The Temptations Of Conscious AI" },
      ...Array.from({ length: 5 }, (_, i) => block(i + 1)),
    ];
    const t = fixture(1, 6).tree;
    const b = planBatches(t, withHeading, { max: 10 })[0]!;
    const out = renderBatch(b, withHeading, "");
    expect(out).toContain("<h2> HEADING:");
    expect(out).not.toContain("<p> HEADING:");
  });
});

describe("labels answer shape eval", () => {
  it("counts malformed schema entries even when their fields look usable", async () => {
    const { faultsOf } = await import("../evals/labels-answer-shape/run.js");
    const raw = JSON.stringify({ labels: [null, { label: "One", n: 1, extra: true }, { label: "Two", n: 2 }] });
    expect(faultsOf(raw, "schema", 2)).toEqual({ "not-a-pair(object)": 2, missing: 1 });
    expect(faultsOf('{"labels":[[1,"One"]]}', "schema", 1)).toEqual({ "not-a-pair(object)": 1, missing: 1 });
  });

  it("replays only the pairs arm as tuples", async () => {
    const { forReplay } = await import("../evals/labels-answer-shape/run.js");
    const raw = '{"labels":[[1,"One"]]}';
    expect(forReplay(raw, "schema")).toBe(raw);
    expect(forReplay(raw, "pairs")).toBe('{"labels":[{"n":1,"label":"One"}]}');
    expect(forReplay("not JSON", "pairs")).toBe("not JSON");
  });
});

describe("parseLabels", () => {
  const { tree, blocks } = fixture(2, 3);
  const batch = planBatches(tree, blocks)[0]!;
  const good = labelsAnswer({
    labels: batch.blocks.map((_, i) => [i + 1, `A claim about paragraph ${i + 1}, at some length`]),
  });

  it("maps ordinals back onto block ids in order", () => {
    const out = parseLabels(good, batch);
    expect(Object.keys(out).sort()).toEqual(batch.blocks.map((b) => b.id).sort());
    expect(out[batch.blocks[0]!.id]).toContain("paragraph 1");
    expect(out[batch.blocks[2]!.id]).toContain("paragraph 3");
  });

  it("strips a code fence the model was told not to write", () => {
    expect(() => parseLabels(["```json", good, "```"].join("\n"), batch)).not.toThrow();
  });

  it("refuses a response that is one label short", () => {
    // The failure this replaces: a bare array would have shifted every later
    // label onto the wrong paragraph, and nothing would have noticed.
    const short = labelsAnswer({ labels: [[1, "One"], [2, "Two"]] });
    expect(() => parseLabels(short, batch)).toThrow(/asked for 6 labels and got 2/);
  });

  it("names which paragraphs are missing, so the gap is findable", () => {
    const short = labelsAnswer({ labels: [[1, "One"], [3, "Three"]] });
    expect(() => parseLabels(short, batch)).toThrow(/missing paragraphs 2, 4/);
  });

  it("says 'paragraph', singular, so one absent label cannot read as four", () => {
    /* The wording that cost a day. A production ingest failed with "this call
       asked for 58 labels and got 57, missing 4", which reads as an
       inconsistency — 58 minus 57 is one, not four — and sent an investigation
       after arithmetic that was correct all along. "4" was the paragraph
       number. docs/plans/260830am-faster-ingest-and-concurrency.md § Stage 1b. */
    const { tree: t, blocks: b } = fixture(1, 6);
    const one = planBatches(t, b)[0]!;
    const short = labelsAnswer({
      labels: one.blocks.map((_, i) => [i + 1, "A label"]).filter(([n]) => n !== 4),
    });
    expect(() => parseLabels(short, one)).toThrow(/asked for 6 labels and got 5, missing paragraph 4\./);
    expect(() => parseLabels(short, one)).not.toThrow(/missing paragraphs/);
  });

  it("says how many were missing when the list is truncated", () => {
    // Five names and a count, rather than five names and no idea whether that
    // is all of them — the same ambiguity in its other form.
    const { tree: t, blocks: b } = fixture(2, 6);
    const one = planBatches(t, b, { max: 12 })[0]!;
    const short = labelsAnswer({ labels: [[1, "One"], [2, "Two"]] });
    expect(() => parseLabels(short, one)).toThrow(
      /missing paragraphs 3, 4, 5, 6, 7 and 5 others \(10 in all\)/,
    );
  });

  it("refuses a label for a paragraph it did not ask about", () => {
    const extra = labelsAnswer({
      labels: [...batch.blocks.map((_, i) => [i + 1, "x"]), [99, "From nowhere"]],
    });
    expect(() => parseLabels(extra, batch)).toThrow(/paragraph 99 was not asked for/);
  });

  it("refuses a duplicate paragraph number rather than keeping the last", () => {
    // This is the case a map keyed by block id could not catch at all:
    // `JSON.parse` silently keeps the last of duplicate keys.
    const dupe = labelsAnswer({
      labels: [[1, "First"], [1, "Also first"], [2, "b"], [3, "c"], [4, "d"], [5, "e"], [6, "f"]],
    });
    expect(() => parseLabels(dupe, batch)).toThrow(/1 repeated paragraph number/);
  });

  it("describes several format faults by count and kind, without quoting their values", () => {
    const mixed = labelsAnswer({
      labels: [
        "ARTICLE_SENTINEL not a pair",
        { n: 2, label: "b", ARTICLE_SENTINEL: "an entry with a third field" },
        ["ARTICLE_SENTINEL", "not an integer"],
        [1, "first"],
        [1, "second"],
        [1, "third"],
      ],
    });
    expect(() => parseLabels(mixed, batch)).toThrow(
      "Nav labels: the answer broke the {n, label} format, with " +
        "2 entries that were not {n, label} pairs, " +
        "1 paragraph number that was not an integer and 2 repeated paragraph numbers. " +
        "Nothing has been written.",
    );
    expect(() => parseLabels(mixed, batch)).not.toThrow(/ARTICLE_SENTINEL/);
  });

  it("refuses an empty label rather than storing a blank row", () => {
    const blank = labelsAnswer({
      labels: batch.blocks.map((_, i) => [i + 1, i === 2 ? "   " : "a real label here"]),
    });
    /* Refused as *missing*, so the retry loop re-asks for it rather than the
       step dying on the first draw — SPIDERYARN-READING2-43, 2026-09-24. */
    expect(() => parseLabels(blank, batch)).toThrow(
      /missing paragraph 3 \(1 label that was empty or not text\)/,
    );
  });

  it("takes a heading's label from the block, not from the model", () => {
    // The prompt asks for the heading copied EXACTLY and the model does not
    // comply: on the two committed articles, 9 of 36 and 3 of 9 heading labels
    // differed from their block — curly apostrophes flattened, authored
    // numbering dropped. The apostrophe half is the same failure as
    // docs/postmortems/260826a-toc-max-tokens.md. A heading's label is knowable without
    // a model, so it is taken rather than requested.
    const heading = { ...block(0), tag: "h2", text: "2: Claude’s core values" };
    const withHeading = [heading, ...Array.from({ length: 5 }, (_, i) => block(i + 1))];
    const t = fixture(1, 6).tree;
    const b = planBatches(t, withHeading, { max: 10 })[0]!;
    const raw = labelsAnswer({
      // What the model actually does: straight apostrophe, numbering gone.
      labels: b.blocks.map((_, i) => [i + 1, i === 0 ? "Claude's core values" : "A label here"]),
    });
    expect(parseLabels(raw, b)[heading.id]).toBe("2: Claude’s core values");
  });

  it("still requires the model to answer about the heading, so the set check holds", () => {
    // Not asking would let a batch skip its headings silently and lose the
    // ordinal-set check's diagnostic value.
    const heading = { ...block(0), tag: "h2", text: "A heading" };
    const withHeading = [heading, ...Array.from({ length: 5 }, (_, i) => block(i + 1))];
    const t = fixture(1, 6).tree;
    const b = planBatches(t, withHeading, { max: 10 })[0]!;
    const missingHeading = labelsAnswer({
      labels: b.blocks.slice(1).map((_, i) => [i + 2, "A label here"]),
    });
    expect(() => parseLabels(missingHeading, b)).toThrow(/missing paragraph 1/);
  });

  it("refuses a shape that is not pairs", () => {
    // Every entry malformed is every paragraph missing, and still a refusal.
    expect(() => parseLabels(labelsAnswer({ labels: ["one", "two"] }), batch)).toThrow(
      /2 entries that were not \{n, label\} pairs/,
    );
    expect(() => parseLabels(JSON.stringify({ nope: [] }), batch)).toThrow(/expected/);
  });

  it("says nothing was written, because nothing was", () => {
    expect(() => parseLabels(labelsAnswer({ labels: [[1, "One"]] }), batch)).toThrow(
      /Nothing has been written/,
    );
  });

  it("marks every unusable answer as retryable, and says which way it was unusable", () => {
    /* **This test asserted the opposite until 2026-09-24**: that a malformed
       shape or a duplicate "is not [retryable] — asking again produces the same
       thing". Production disproved it. SPIDERYARN-READING2-43 died on the first
       draw with a bad pair, and Greg's Retry then succeeded, because a fresh
       sample wrote that pair properly. Nor was the retry ever a loop: it is one
       re-ask, or one re-draw, bounded by `acceptGap`. So every unusable answer
       is now a `BatchIncomplete`, and its `fault` says which kind: an empty
       label is a shortfall, a broken format a re-draw.
       docs/postmortems/260924a-a-malformed-label-pair-kills-the-step-without-a-retry.md. */
    const thrown = (raw: string): BatchIncomplete => {
      try {
        parseLabels(raw, batch);
      } catch (err) {
        expect(err).toBeInstanceOf(BatchIncomplete);
        return err as BatchIncomplete;
      }
      return expect.unreachable("should have thrown");
    };

    expect(thrown(labelsAnswer({ labels: [[1, "One"], [2, "Two"]] })).fault).toBe("short");

    const dupe = thrown(
      labelsAnswer({
        labels: [[1, "a"], [1, "b"], [2, "c"], [3, "d"], [4, "e"], [5, "f"], [6, "g"]],
      }),
    );
    // A format fault, so a whole re-draw: no shortfall for `acceptGap` to forgive.
    expect(dupe.fault).toBe("malformed-pair");
    expect(dupe.shortfall).toBeUndefined();

    const blank = thrown(
      labelsAnswer({ labels: batch.blocks.map((_, i) => [i + 1, i === 0 ? "" : "a label"]) }),
    );
    expect(blank.fault).toBe("short");
    expect(blank.shortfall?.missing).toEqual([1]);

    const notAList = thrown(labelsAnswer({ labels: "no" }));
    expect(notAList.fault).toBe("not-a-list");
    expect(notAList.shortfall, "nothing to keep, so a re-draw").toBeUndefined();

    expect(thrown("I would rather not.").fault).toBe("unparseable");
  });
});

describe("LabelsFailed", () => {
  it("uses the registered code from an Anthropic failure, never its upstream text", () => {
    const secret = "ARTICLE_SENTINEL private upstream text";
    const upstream = APIError.generate(
      429,
      { error: { message: secret } },
      undefined,
      new Headers(),
    );
    const first = new BatchIncomplete("short", "a safe first-attempt diagnostic");
    const failed = new LabelsFailed("a safe combined diagnostic", first, anthropicCallFailed(upstream));

    expect(failed.code).toBe("short+ai-busy");
    expect(failed.code).not.toContain(secret);
  });

  it("calls an unrecognised second error other, without copying its text", () => {
    const secret = "ARTICLE_SENTINEL private article text";
    const first = new BatchIncomplete("short", "a safe first-attempt diagnostic");
    const failed = new LabelsFailed("a safe combined diagnostic", first, new Error(secret));

    expect(failed.code).toBe("short+other");
    expect(failed.code).not.toContain(secret);
  });

  it("remains an ordinary retryable step failure at the job boundary", () => {
    const first = new BatchIncomplete("short", "the first answer was short");
    const failed = new LabelsFailed(
      "The nav labels for one section failed twice.",
      first,
      new BatchIncomplete("short", "the second answer was short"),
    );
    const previous = new Error("The nav labels for one section failed twice.");

    expect(failed).toBeInstanceOf(Error);
    expect(failed).not.toBeInstanceOf(BatchIncomplete);
    expect(failureKindOf(failed)).toBe(failureKindOf(previous));
    expect(readerFailureOf(failed, "Labelling the paragraphs")).toEqual(
      readerFailureOf(previous, "Labelling the paragraphs"),
    );
  });
});

describe("mergeLabels", () => {
  const { tree, blocks } = fixture(3, 4, [5]);

  it("puts a label on the leaf whose block it names, and nowhere else", () => {
    const labels = { [blocks[0]!.id]: "The opening claim, stated plainly and at length" };
    const merged = mergeLabels(tree, labels);
    const leaves = Object.values(merged.nodes).filter((n) => n.children.length === 0);
    expect(leaves.filter((n) => n.navLabel)).toHaveLength(1);
    expect(leaves.find((n) => n.range[0] === blocks[0]!.id)?.navLabel).toBe(labels[blocks[0]!.id]);
  });

  it("never labels an internal node", () => {
    // A gist and a navLabel are different lengths for different columns
    // (docs/project/structure-step.md). Crossing them would render one in
    // the other's place with nothing to see.
    const labels = Object.fromEntries(blocks.map((b) => [b.id, "A label of about the right length"]));
    const merged = mergeLabels(tree, labels);
    for (const node of Object.values(merged.nodes)) {
      if (node.children.length > 0) expect(node.navLabel).toBeUndefined();
    }
  });

  it("leaves the original tree alone", () => {
    const before = JSON.stringify(tree);
    mergeLabels(tree, { [blocks[0]!.id]: "Some label" });
    expect(JSON.stringify(tree)).toBe(before);
  });

  it("replaces the labels rather than overlaying them on last run's", () => {
    // Overlaying reads like politeness and is a trap. A re-run that covered
    // less than the whole article would write a tree mixing this run's labels
    // with the previous run's, with nothing recording which was which — two
    // prompts' output in one artefact, indistinguishable. Found by an
    // adversarial review, 2026-08-26, on `npm run labels`; the command went on
    // 2026-09-05, and every route that still reaches this function — the queue,
    // from a browser or from scripts/stage.ts — arrives here the same way.
    const first = mergeLabels(tree, {
      [blocks[0]!.id]: "The label from the first run, at a workable length",
      [blocks[1]!.id]: "Another label from the first run, also long enough",
    });
    const second = mergeLabels(first, {
      [blocks[0]!.id]: "The label from the second run, at a workable length",
    });
    const leafFor = (id: string) =>
      Object.values(second.nodes).find((n) => n.children.length === 0 && n.range[0] === id);

    expect(leafFor(blocks[0]!.id)?.navLabel).toContain("second run");
    expect(leafFor(blocks[1]!.id)?.navLabel).toBeUndefined();
  });

  /**
   * **The property both writers of the `tree` column rest on**, and since
   * 2026-09-07 the one `writeArtefacts` refuses a write over.
   *
   * `structure` stamps `structureHash(structure)` into its manifest and hands
   * back `mergeLabels(structure, {})`; the `labels` step stamps the same hash
   * (through `generateLabels` — pinned above at *records the manifest that lets
   * a stale complete set be spotted*) and hands back
   * `mergeLabels(structure, run.file.labels)`. Both therefore claim a hash of
   * the tree *before* the merge about the tree *after* it, and the claim is only
   * true because `mergeLabels` touches `navLabel` and `structureHash` does not
   * hash it. GPT Sol's F2 on stage 2a asked for that to be checked rather than
   * asserted, and this is the check.
   */
  it("leaves structureHash exactly where it was, which is what lets a manifest describe the merged tree", () => {
    const labels = Object.fromEntries(blocks.map((b) => [b.id, `A label for ${b.id}`]));
    const before = structureHash(tree);
    expect(structureHash(mergeLabels(tree, labels))).toBe(before);
    /* And in the other direction: labels removed again, which is the pending
       manifest's merge. */
    expect(structureHash(mergeLabels(mergeLabels(tree, labels), {}))).toBe(before);
  });

  it("leaves it where it was on a supplemented tree too, which hashes by a different canonical form", () => {
    /* `structureHash` has two canonical forms: a legacy NUL-joined one, and a
       JSON one used when any node carries a `treatment` or when a title or gist
       contains a delimiter. A property proved on one form and not the other is
       half a property — and the second form is the one every tree written after
       2026-08-28 with apparatus in it takes. src/source-hash.ts. */
    const NUL = String.fromCharCode(0);
    const supplemented: Tree = {
      ...tree,
      nodes: Object.fromEntries(
        Object.entries(tree.nodes).map(([id, node], i) => [
          id,
          i === 0
            ? { ...node, treatment: "supplement" as const, title: `A${NUL}B` }
            : node,
        ]),
      ),
    };
    const labels = Object.fromEntries(blocks.map((b) => [b.id, `A label for ${b.id}`]));
    expect(structureHash(mergeLabels(supplemented, labels))).toBe(structureHash(supplemented));
  });

  it("drops navLabel as a key, not just as a value", () => {
    // A key whose value is `undefined` vanishes when the tree is written to
    // disk but exists in memory, which is how two objects that stringify
    // identically stop comparing equal.
    const merged = mergeLabels(mergeLabels(tree, { [blocks[0]!.id]: "A label" }), {});
    const leaf = Object.values(merged.nodes).find((n) => n.range[0] === blocks[0]!.id)!;
    expect("navLabel" in leaf).toBe(false);
  });
});

/**
 * The one wrong answer `parseLabels` cannot see.
 *
 * The exact-set check stops a *dropped* entry. It cannot stop a model that
 * loses count internally and returns a complete, exactly-sized set in which
 * pair n describes paragraph n+1 — every check passes and every label from the
 * slip onwards is on the wrong paragraph. Raised by an adversarial review,
 * 2026-08-26, which noted the measure capable of catching it already existed in
 * the eval and was wired to nothing.
 */
describe("detectShift", () => {
  /** Blocks whose vocabulary is distinctive enough to tell apart. */
  const topics = [
    "photosynthesis converts sunlight into chemical energy inside chloroplasts",
    "mitochondria respire glucose and release adenosine triphosphate steadily",
    "ribosomes translate messenger sequences into folded polypeptide chains",
    "lysosomes digest worn organelles using acidic hydrolytic enzymes",
    "microtubules organise spindle fibres during chromosomal separation",
    "membranes regulate osmotic pressure through embedded transport proteins",
    "telomeres shorten with each replication until senescence arrives",
    "histones coil chromatin into densely packed nucleosome structures",
    "vacuoles store water and maintain turgor within plant tissue",
    "flagella propel motile cells using rotary molecular engines",
    "peroxisomes neutralise reactive oxygen through catalase activity",
    "centrioles duplicate before mitosis and anchor the spindle apparatus",
    "plasmids carry accessory genes between bacteria by conjugation",
    "chaperones refold misfolded proteins before aggregation becomes toxic",
  ];
  const topicBlocks: Block[] = topics.map((text, i) => ({ ...block(i), text }));
  const tree = fixture(1, topics.length).tree;
  // 14 distinctive paragraphs — above MIN_SHIFT_EVIDENCE, which is what stops
  // the check judging a batch too small to have a pattern in it.

  const batch = planBatches(tree, topicBlocks, { max: 20 })[0]!;
  /** A label made from its own block's distinctive words. */
  const labelFor = (text: string) => text.split(" ").slice(0, 5).join(" ");

  it("passes labels that sit on their own paragraphs", () => {
    const labels = Object.fromEntries(topicBlocks.map((b) => [b.id, labelFor(b.text)]));
    expect(() => detectShift(labels, batch)).not.toThrow();
  });

  it("catches a whole batch shifted by one, which every other check accepts", () => {
    // Note what this response is: the right count, the right paragraph numbers,
    // no duplicates, no blanks, nothing truncated. parseLabels is happy with it.
    const shifted = Object.fromEntries(
      topicBlocks.map((b, i) => [b.id, labelFor(topics[i + 1] ?? topics[0]!)]),
    );
    expect(() => parseLabels(
      labelsAnswer({ labels: batch.blocks.map((b, i) => [i + 1, shifted[b.id]]) }),
      batch,
    )).not.toThrow();

    expect(() => detectShift(shifted, batch)).toThrow(BatchIncomplete);
    expect(() => detectShift(shifted, batch)).toThrow(/the paragraph after it/);
  });

  it("catches a shift the other way too", () => {
    const shifted = Object.fromEntries(
      topicBlocks.map((b, i) => [b.id, labelFor(topics[i - 1] ?? topics.at(-1)!)]),
    );
    expect(() => detectShift(shifted, batch)).toThrow(/the paragraph before it/);
  });

  it("is comparative, so one oddly-worded label does not fail a good batch", () => {
    // Absolute overlap proves nothing: adjacent paragraphs of one article share
    // plenty of vocabulary, and a legitimately abstractive label may share none
    // with its block. Only a neighbour winning *across the batch* is evidence.
    const labels = Object.fromEntries(topicBlocks.map((b) => [b.id, labelFor(b.text)]));
    labels[topicBlocks[3]!.id] = "an entirely unrelated remark about weather";
    expect(() => detectShift(labels, batch)).not.toThrow();
  });

  it("clears the real fixture by a wide margin, so it will not fail a real ingest", () => {
    // A heuristic that throws needs its distance from the threshold measured,
    // not assumed — a false positive here fails an ingest that was fine. On the
    // eleven batches of the three committed articles, a label's overlap with its
    // own paragraph runs 3.4x to 10.5x its overlap with the best neighbour. This
    // pins the committed fixture to the bottom of that range, so a prompt change
    // that stops labels using the paragraph's own words goes red here rather
    // than being discovered when detectShift starts refusing real articles.
    const tree = read<Tree>("example/tree.json");
    const { blocks: fixtureBlocks } = read<{ blocks: Block[] }>("example/blocks.json");
    const labels: Record<string, string> = {};
    for (const n of Object.values(tree.nodes)) {
      if (n.children.length === 0 && n.navLabel) labels[n.range[0]] = n.navLabel;
    }
    const batch = planBatches(tree, fixtureBlocks)[0]!;
    expect(batch.blocks.length).toBeGreaterThan(20);
    expect(() => detectShift(labels, batch)).not.toThrow();
    expect(() => detectShift(shiftBy(labels, batch, 1), batch)).toThrow(BatchIncomplete);
  });

  /** The same labels, each moved onto the next paragraph along. */
  function shiftBy(
    labels: Record<string, string>,
    batch: ReturnType<typeof planBatches>[number],
    by: number,
  ): Record<string, string> {
    const out: Record<string, string> = {};
    batch.blocks.forEach((b, i) => {
      const from = batch.blocks[i + by];
      if (from && labels[from.id]) out[b.id] = labels[from.id]!;
    });
    return out;
  }

  it("stays silent on a language its word-splitting cannot read", () => {
    // Not "passes" — declines to judge. The first version split on [a-z], so a
    // Greek article produced empty sets everywhere, every score was zero, and
    // `own >= best` answered yes to 0 >= 0: the gate reported itself satisfied
    // having examined nothing. Now the splitting is Unicode-aware, and where
    // there is genuinely no signal the evidence floor is what keeps it quiet.
    // The same mistake as `\b` in docs/project/glossary.md.
    const greek = [
      "Η συνείδηση δεν είναι υπολογισμός αλλά βιολογική διαδικασία",
      "Ο εγκέφαλος προβλέπει συνεχώς τις αισθητηριακές του εισροές",
      "Η αντίληψη μοιάζει με ελεγχόμενη παραίσθηση κατά τον Seth",
    ];
    expect(contentWords(greek[0]!).size).toBeGreaterThan(3);

    const blocks = greek.map((text, i) => ({ ...block(i), text }));
    const t = fixture(1, greek.length).tree;
    const b = planBatches(t, blocks, { max: 20 })[0]!;
    const nonsense = Object.fromEntries(blocks.map((x) => [x.id, "εντελώς άσχετα λόγια εδώ"]));
    expect(() => detectShift(nonsense, b)).not.toThrow();
  });

  it("stays silent on a list whose rows all resemble each other", () => {
    // A table or a list of near-identical items pushes every alignment together,
    // so a tiny accidental imbalance used to be enough to throw. The votes now
    // have to point the same way, which near-identical rows cannot make them do.
    const rows = Array.from(
      { length: 16 },
      (_, i) => `Item ${i}: the same clause repeated with one changed number, ${i * 7}.`,
    );
    const blocks = rows.map((text, i) => ({ ...block(i), text }));
    const t = fixture(1, rows.length).tree;
    const b = planBatches(t, blocks, { max: 20 })[0]!;
    const labels = Object.fromEntries(
      blocks.map((x, i) => [x.id, `The same clause repeated with one changed number ${i * 7}`]),
    );
    expect(() => detectShift(labels, b)).not.toThrow();
  });

  it("does not fail a batch where most labels are right and a few are odd", () => {
    // SHIFT_OWN_CEILING. A third of a batch reading oddly is an editorial
    // problem; it is not the model having lost its place, and failing the whole
    // batch for it would throw away twelve good labels.
    const labels = Object.fromEntries(topicBlocks.map((b) => [b.id, labelFor(b.text)]));
    for (const i of [1, 4, 9]) labels[topicBlocks[i]!.id] = "a remark about the weather outside";
    expect(() => detectShift(labels, batch)).not.toThrow();
  });

  it("says nothing about a batch too short to tell a lean from a shift", () => {
    const small = fixture(1, 4);
    const tiny = planBatches(small.tree, small.blocks, { max: 20 })[0]!;
    const nonsense = Object.fromEntries(small.blocks.map((b) => [b.id, "unrelated words entirely"]));
    expect(() => detectShift(nonsense, tiny)).not.toThrow();
  });
});

describe("assertEveryBlockLabelled", () => {
  const { blocks } = fixture(3, 4, [5]);
  const complete = Object.fromEntries(
    blocks.filter((b) => b.gistable).map((b) => [b.id, "A label of about the right length"]),
  );

  it("passes a complete set", () => {
    expect(() => assertEveryBlockLabelled(complete, blocks)).not.toThrow();
  });

  it("refuses a gap, and names where it is", () => {
    // `npm run labels -- <dir>` did not go through generateStructure, so this
    // was the only thing between a short answer and a rewritten tree.json on
    // that path. The command went on 2026-09-05 and the check stays: it is
    // stated on `mergeLabels`'s own input, so it covers whatever calls it next.
    const { [blocks[0]!.id]: _gone, ...short } = complete;
    expect(() => assertEveryBlockLabelled(short, blocks)).toThrow(/came back without one/);
    expect(() => assertEveryBlockLabelled(short, blocks)).toThrow(blocks[0]!.id);
  });

  it("does not ask for a label on a non-gistable block", () => {
    expect(() => assertEveryBlockLabelled(complete, blocks)).not.toThrow();
    expect(complete[blocks[5]!.id]).toBeUndefined();
  });

  it("does not ask for a label on a footnote either", () => {
    /* This one throws, so it had to move to `isStructural` in the same edit as
       `planBatches` — a stage whose batches skip the notes and whose final
       check still demands them stops on its own assertion. Same predicate,
       same commit. */
    const noted = blocks.map((b, i) =>
      i >= 8 ? { ...b, role: "footnote" as const, treatment: "supplement" as const } : b,
    );
    const bodyOnly = Object.fromEntries(
      Object.entries(complete).filter(([id]) => noted.slice(0, 8).some((b) => b.id === id)),
    );
    expect(() => assertEveryBlockLabelled(bodyOnly, noted)).not.toThrow();
  });

  it("allows a gap the label pass reported dropping", () => {
    /* The bounded partial accept (src/labels.ts § `acceptGap`) leaves a leaf
       bare on purpose, so this gate has to let exactly those through — and
       nothing else. */
    const { [blocks[0]!.id]: _gone, ...short } = complete;
    expect(() => assertEveryBlockLabelled(short, blocks, [blocks[0]!.id])).not.toThrow();
  });

  it("still refuses a gap when the drop was somewhere else entirely", () => {
    /* The control, and the reason the list is passed rather than a count. One
       block dropped and a *different* block missing is a gap between the
       batches wearing a drop's clothes — the failure this function exists for,
       and the one no per-batch check can see. */
    const { [blocks[0]!.id]: _gone, ...short } = complete;
    expect(() => assertEveryBlockLabelled(short, blocks, [blocks[1]!.id])).toThrow(
      /no batch reported dropping it/,
    );
  });

  it("still refuses a gap in the body when the notes are unlabelled", () => {
    // The control: the relaxation above must not have turned the check off.
    const noted = blocks.map((b, i) =>
      i >= 8 ? { ...b, role: "footnote" as const, treatment: "supplement" as const } : b,
    );
    const missingOne = Object.fromEntries(
      Object.entries(complete).filter(
        ([id]) => id !== blocks[0]!.id && noted.slice(0, 8).some((b) => b.id === id),
      ),
    );
    expect(() => assertEveryBlockLabelled(missingOne, noted)).toThrow(/came back without one/);
  });
});

describe("batchParts — the cache boundary", () => {
  const { tree, blocks } = fixture(30, 6);
  const outline = renderOutline(tree);
  const batches = planBatches(tree, blocks);

  it("gives every batch the identical shared part", () => {
    /* The whole reason the split exists. These four requests run at once and
       share one cached prefix, so if the shared halves ever differ by a byte the
       fan-out silently pays full price four times over and nothing is red. */
    const shared = batches.map((b) => batchParts(b, blocks, outline).shared);
    expect(shared.length).toBeGreaterThan(1);
    for (const one of shared) expect(one).toBe(shared[0]);
  });

  it("keeps this batch's own sections out of the shared part", () => {
    // A breakpoint placed after the varying text is worse than no breakpoint:
    // every call writes a new entry and none ever reads one.
    const { shared } = batchParts(batches[0]!, blocks, outline);
    expect(shared).not.toContain("THE SECTIONS YOU ARE LABELLING");
    expect(shared).not.toContain("PARAGRAPHS");
  });

  it("loses nothing — the two parts rejoin as the original prompt", () => {
    /* The split is a cut through `renderBatch`'s own output, so this holds it to
       that. If the two ever stop reassembling, the model is being sent something
       nobody wrote. */
    const batch = batches[0]!;
    const { shared, own } = batchParts(batch, blocks, outline);
    expect(`${shared}\n\n${own}`).toBe(renderBatch(batch, blocks, outline));
  });

  it("puts the outline in the shared part", () => {
    const { shared } = batchParts(batches[0]!, blocks, outline);
    expect(shared).toContain("THE ARTICLE'S OUTLINE");
    expect(shared).toContain(outline);
  });

  it("cuts the message without losing or duplicating a byte", () => {
    /* The two parts have to reassemble into exactly what `renderBatch` wrote,
       because they are two halves of one request: anything dropped at the seam
       is content the model never sees, and anything duplicated is content it
       sees twice, and neither would throw.

       This replaced a test called "refuses to guess when the boundary is
       missing", which asserted `shared === "" ? own : shared` was truthy — true
       on the ordinary path, so it passed without ever reaching the branch it
       named. `renderBatch` always emits the marker, so that branch is not
       reachable through the public API at all; it is defensive, and saying so
       is more honest than a test that pretends to cover it.
       GPT-5.6-sol, 2026-08-26. */
    const whole = renderBatch(batches[0]!, blocks, outline);
    const { shared, own } = batchParts(batches[0]!, blocks, outline);
    expect(shared).not.toBe("");
    expect(`${shared}\n\n${own}`).toBe(whole);
  });
});

/**
 * The fingerprint, the checkpoint, and the resume — the three pieces that stop
 * a transient failure eight batches into a book costing the whole book.
 *
 * Every test here is about the wrong-answer direction. A resume that refuses
 * too often costs money and nothing else; a resume that accepts too readily
 * publishes labels written for a different article, and the article looks
 * finished. So most of what follows is checking that things are *refused*.
 */
describe("batchFingerprint", () => {
  /**
   * **Every real fingerprint is a key the checkpoint store would accept.**
   *
   * `docs/plans/260827aa-delete-the-importer.md` § B3 moves this checkpoint into a
   * `checkpoints` table whose `key` column carries a CHECK constraint,
   * `^[a-z0-9][a-z0-9_-]{0,127}$` — narrower than "any string", because the
   * filesystem adapter turns the key into a file name and macOS is
   * case-insensitive. This is the real function's real output, over a whole
   * plan's worth of batches, rather than an agreement that hex looks fine.
   *
   * Upper-case hex, a `:` or `=` separator, a base64url `+`, or anything past
   * 128 characters would all survive every other test in this file and then be
   * rejected by the database in landing D — landing cleanly and breaking later.
   * `docs/reusable/silent-success.md`.
   *
   * The regex is spelt out rather than imported on purpose: importing
   * `src/store/checkpoints.ts` here would let a change to the constraint relax
   * this assertion in the same edit. If the two ever disagree, one is wrong and
   * somebody should look.
   */
  it("mints keys the checkpoint store's key constraint accepts", () => {
    const { tree, blocks } = fixture(6, 7);
    const outline = renderOutline(tree);
    const batches = planBatches(tree, blocks);
    /* Not vacuous: an empty plan would pass every assertion in the loop. */
    expect(batches.length).toBeGreaterThan(0);
    for (const batch of batches) {
      expect(batchFingerprint(batch, blocks, outline, "standard")).toMatch(/^[a-z0-9][a-z0-9_-]{0,127}$/);
    }
  });

  it("is stable across calls with the same inputs", () => {
    const { tree, blocks } = fixture(6, 7);
    const outline = renderOutline(tree);
    const [batch] = planBatches(tree, blocks);
    expect(batchFingerprint(batch!, blocks, outline, "standard")).toBe(
      batchFingerprint(batch!, blocks, outline, "standard"),
    );
  });

  it("changes with the model's power — an Opus run must not reuse a Sonnet batch", () => {
    /* A checkpoint is a paid-for answer reused, so unlike a freshness stamp it
       keys on the exact model: plan 260930f decision 7. */
    const { tree, blocks } = fixture(6, 7);
    const outline = renderOutline(tree);
    const batch = planBatches(tree, blocks)[0]!;
    expect(batchFingerprint(batch, blocks, outline, "high")).not.toBe(
      batchFingerprint(batch, blocks, outline, "standard"),
    );
  });

  it("changes when the structure moves but the blocks do not — the whole point", () => {
    // This is the case that block ids cannot see and that resuming by id would
    // get wrong: same paragraphs, same call, different article around them. A
    // label written to tell a paragraph apart from one set of neighbours is not
    // a label for a different set.
    const { tree, blocks } = fixture(6, 7);
    const before = batchFingerprint(planBatches(tree, blocks)[0]!, blocks, renderOutline(tree), "standard");

    const moved: Tree = {
      ...tree,
      nodes: Object.fromEntries(
        Object.entries(tree.nodes).map(([id, node]) => [
          id,
          node.title === "Section 3" ? { ...node, title: "Something else entirely" } : node,
        ]),
      ),
    };
    const after = batchFingerprint(planBatches(moved, blocks)[0]!, blocks, renderOutline(moved), "standard");
    expect(after).not.toBe(before);
  });

  it("changes when a gist the prompt shows changes", () => {
    const { tree, blocks } = fixture(6, 7);
    const first = planBatches(tree, blocks)[0]!;
    const outline = renderOutline(tree);
    const before = batchFingerprint(first, blocks, outline, "standard");

    const restated: Tree = {
      ...tree,
      nodes: Object.fromEntries(
        Object.entries(tree.nodes).map(([id, node]) => [
          id,
          node.gist ? { ...node, gist: "A different claim about the section." } : node,
        ]),
      ),
    };
    const after = batchFingerprint(planBatches(restated, blocks)[0]!, blocks, renderOutline(restated), "standard");
    expect(after).not.toBe(before);
  });

  it("changes when a sibling boundary moves and nothing else does", () => {
    /* The hole this closes. Move one paragraph from one lowest-level section
       into the one beside it, leave both titles and both gists alone, and put
       both sections in the same call: the outline is identical, the section
       preamble is identical, the numbered paragraphs are identical and in the
       same order, and the block-id list is identical. Every byte the model
       would see is the same. Only the grouping changed — and the grouping is
       the single thing this stage rests on, so the labels are now written to
       tell a paragraph apart from a different set of neighbours.

       The first fingerprint hashed the rendered prompt and the ids, so it
       matched, and the old labels were reused with nothing going red anywhere.
       Found by GPT-5.6-sol, 2026-08-26. */
    const { tree, blocks } = fixture(6, 7);
    const moved = withMovedBoundary(tree, blocks);

    const before = planBatches(tree, blocks)[0]!;
    const after = planBatches(moved, blocks)[0]!;

    // The premise: everything the model sees really is unchanged.
    expect(renderBatch(after, blocks, renderOutline(moved))).toBe(
      renderBatch(before, blocks, renderOutline(tree)),
    );
    expect(after.blocks.map((b) => b.id)).toEqual(before.blocks.map((b) => b.id));
    expect(after.setStarts).not.toEqual(before.setStarts);

    // And the fingerprint sees it anyway.
    expect(batchFingerprint(after, blocks, renderOutline(moved), "standard")).not.toBe(
      batchFingerprint(before, blocks, renderOutline(tree), "standard"),
    );
  });

  it("changes when a paragraph's text changes", () => {
    const { tree, blocks } = fixture(6, 7);
    const outline = renderOutline(tree);
    const before = batchFingerprint(planBatches(tree, blocks)[0]!, blocks, outline, "standard");
    const edited = blocks.map((b, i) => (i === 2 ? { ...b, text: "Rewritten entirely." } : b));
    const after = batchFingerprint(planBatches(tree, edited)[0]!, edited, outline, "standard");
    expect(after).not.toBe(before);
  });

  it("distinguishes two batches whose prose is identical", () => {
    // Boilerplate repeats. If two batches could share a fingerprint, a resume
    // would fill one from the other's labels — a wrong answer, not a gap.
    const { tree, blocks } = fixture(4, 7);
    const same = blocks.map((b) => ({ ...b, text: "The same sentence, every time." }));
    const outline = renderOutline(tree);
    const batches = planBatches(tree, same, { max: 7 });
    expect(batches.length).toBeGreaterThan(1);
    const prints = batches.map((b) => batchFingerprint(b, same, outline, "standard"));
    expect(new Set(prints).size).toBe(prints.length);
  });
});

describe("prefixIsCacheable", () => {
  it("is true for the outlines our articles actually have, on both capable models", () => {
    /* Until 2026-10-09 this was false at standard power: ~660 and ~950-token
       outlines under Sonnet 5's 1,024 floor, so the warm-up was skipped.
       Sonnet 5.5, like Opus 5.5, caches from 512 tokens (`cacheFloorFor`,
       plan 261009a), and the system prompt alone clears that — so now every
       labels run has a prefix worth warming, at either power. The 1,024 case
       itself is tested in tests/article-prompt.test.ts. */
    const outline = renderOutline(fixture(6, 7).tree);
    expect(prefixIsCacheable(outline, "standard")).toBe(true);
    expect(prefixIsCacheable(outline, "high")).toBe(true);
  });

  it("is true once the prefix clears the floor", () => {
    // Tested at the decision rather than through a run, because through a run
    // the only observable is a boolean the run copied out of here — which would
    // pass whatever the threshold said. Four characters a token, so 4,096
    // characters is comfortably over 1,024 tokens even with the system prompt
    // discounted entirely.
    expect(prefixIsCacheable("x".repeat(4_096), "standard")).toBe(true);
  });
});

describe("usableEntry", () => {
  const entry = {
    fingerprint: "ff00",
    labels: { "spya-000000": "A label" },
    record: { blocks: ["spya-000000"], setStarts: [0], inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, ms: 1 },
  };

  /**
   * **This replaced `usableCheckpoint` on 2026-09-01, and lost a layer with
   * it.** That one was handed a whole file and had to agree about four manifest
   * fields — version, generator, slug, source hash — before it could look at a
   * single entry, because the file might have been written by a run against a
   * different article. One row per batch in an article-scoped table deletes
   * that job: the store refuses any article but its own
   * (tests/store-checkpoints.test.ts § *two articles do not see each other's
   * entries*), and the key is `batchFingerprint`, which already carries the
   * prompt version, the model, the block ids and the sibling grouping. The
   * four-field tests went with the four fields. What is left is the half that
   * still has work to do: a value the store handed back is not necessarily a
   * batch.
   */
  it("accepts a well-formed entry", () => {
    expect(usableEntry(entry)?.labels).toEqual({ "spya-000000": "A label" });
  });

  it("is worth nothing rather than a guess when handed rubbish", () => {
    for (const junk of [undefined, null, "a string", 42, [], { batches: "no" }]) {
      expect(usableEntry(junk)).toBe(null);
    }
  });

  it("refuses a malformed entry field by field", () => {
    /* One case per field, because a check that quietly stopped looking at one
       of them would still pass every other test in this file — and what it
       would then do is resume a batch from a value that is not one. */
    expect(usableEntry({ fingerprint: "", labels: {}, record: entry.record })).toBe(null);
    expect(usableEntry({ fingerprint: "aa11", labels: null, record: entry.record })).toBe(null);
    expect(usableEntry({ fingerprint: "bb22", labels: { x: "" }, record: entry.record })).toBe(null);
    expect(usableEntry({ fingerprint: "cc33", labels: { x: 4 }, record: entry.record })).toBe(null);
    expect(usableEntry({ fingerprint: "dd44", labels: { x: "fine" }, record: { blocks: "no" } })).toBe(null);
  });
});

/* **`serialise` was tested here and is gone.** It ran overlapping checkpoint
   writes one at a time, because four batches landing at once each rewrote the
   whole `labels-progress.json` and the last rename won — a file that should
   hold four holding one, with nothing red. One row per batch under four
   different keys cannot do that to each other, so the hazard is removed rather
   than guarded and the helper went with it (2026-09-01). */
describe("generateLabels, resuming", () => {
  /**
   * A checkpoint holding every batch of a plan, written the way a run would.
   *
   * The labels are made up; that is fine, because what these tests check is
   * *which* labels come back and whether anything went to the model, not what a
   * model would have said.
   */
  async function checkpointFor(
    store: CheckpointStore,
    tree: Tree,
    blocks: Block[],
  ): Promise<Batch[]> {
    const outline = renderOutline(tree);
    const batches = planBatches(tree, blocks);
    for (const batch of batches) {
      const fingerprint = batchFingerprint(batch, blocks, outline, "standard");
      await store.write("test", "structure-labels", fingerprint, {
        fingerprint,
        labels: Object.fromEntries(batch.blocks.map((b) => [b.id, `Saved label for ${b.id}`])),
        record: {
          blocks: batch.blocks.map((b) => b.id),
          setStarts: batch.setStarts,
          inputTokens: 100,
          outputTokens: 50,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          ms: 10,
        },
      });
    }
    return batches;
  }


  /**
   * Run `fn` with every credential the Anthropic SDK would accept removed.
   *
   * This is how the resume tests prove no batch quietly went and asked again:
   * with nothing to authenticate with, a single request throws. Counting calls
   * would prove it only if the counter were wired to the thing that costs
   * money; taking the money away needs no wiring.
   *
   * `ANTHROPIC_AUTH_TOKEN` as well as the API key, because the SDK accepts
   * either and a test that removed only one would pass on a laptop and stop
   * testing anything on a machine that had the other. GPT-5.6-sol, 2026-08-26.
   */
  async function noAuth(fn: () => Promise<void>): Promise<void> {
    /* `OPENROUTER_API_KEY` is the one that matters since 2026-08-27: the stage
       reaches the SDK through `messagesClient()` in src/messages-stream.ts,
       which reads that name and no other. The two Anthropic names stay because
       they are still what a bare `new Anthropic(...)` would pick up, and a
       future call site that went back to one must not quietly find a key here.
       Named explicitly rather than trusted to be absent — vite.config.ts's
       `loadEnvLocal()` leaks into vitest, so a key in `.env.local` would
       otherwise turn "no key, so it throws" into a real paid call on Greg's
       machine and nowhere else. */
    const saved = {
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      ANTHROPIC_AUTH_TOKEN: process.env.ANTHROPIC_AUTH_TOKEN,
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    };
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    delete process.env.OPENROUTER_API_KEY;
    try {
      await fn();
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v !== undefined) process.env[k] = v;
      }
    }
  }

  /* A store per test, so nothing carries between them. It is bound to `"test"`,
     which is the slug every fixture here uses — a store built for one article
     and asked about another throws before it reads anything, which is what
     stops one document's labels being served to a different document. */
  let store: MemoryCheckpoints;
  beforeEach(() => {
    store = memoryCheckpoints({ slug: "test", articleId: "article-under-test" });
  });

  it("makes no model call at all when every batch is in the checkpoint", async () => {
    /* The API key is deliberately removed for this test. If a single batch went
       to the model the SDK's constructor would throw, and the test would fail
       for exactly the right reason — which is the only way to prove a resumed
       batch did not quietly go and ask again. Counting calls would prove the
       same thing only if the counter were wired to the thing that costs money. */
    await noAuth(async () => {
      const { tree, blocks } = fixture(6, 7);
      const batches = await checkpointFor(store, tree, blocks);

      const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: store });

      expect(run.resumed).toBe(batches.length);
      expect(run.batches).toBe(batches.length);
      expect(run.inputTokens).toBe(0);
      expect(run.outputTokens).toBe(0);
      expect(Object.keys(run.labels).length).toBe(blocks.length);
      expect(run.labels[blocks[0]!.id]).toBe(`Saved label for ${blocks[0]!.id}`);
      /* The artefact keeps the per-batch figures of the calls that made these
         labels, whenever they happened; the run reports what *it* spent. The two
         disagreeing on a resumed run is the intended behaviour, and pinning it
         here is what stops someone "fixing" one of them. */
      expect(run.file.batches?.reduce((n, r) => n + r.inputTokens, 0)).toBe(100 * batches.length);
    });
  });

  it("records the manifest that lets a stale complete set be spotted", async () => {
    await noAuth(async () => {
      const { tree, blocks } = fixture(6, 7);
      await checkpointFor(store, tree, blocks);
      const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: store });

      expect(run.file.sourceHash).toBe(hashBlocks(blocks));
      expect(run.file.structureVersion).toBe(tree.version);
      /* Not just "sixteen hex characters" — that passes for any hash of
         anything, including one taken over a constant. What the field claims is
         that it changes when the structure changes, so that is what is checked. */
      expect(run.file.structureHash).toBe(structureHash(tree));
      const moved = withMovedBoundary(tree, blocks);
      expect(structureHash(moved)).not.toBe(structureHash(tree));
    });
  });

  it("reuses nothing when only a sibling boundary has moved under the checkpoint", async () => {
    /* Same blocks, same source hash, same titles and gists — so the manifest
       agrees and the rendered prompt is identical. Only the grouping moved.

       Driven through `generateLabels` rather than by comparing fingerprints by
       hand, because the wiring is the part that can be wrong: a check that
       computes both sides itself passes just as happily when the resume path
       never consults it. With no credentials, a run that refuses to resume has
       to go to the model, and going to the model throws — with the SDK's own
       "Could not resolve authentication method", which src/anthropic-call.ts
       now catches and replaces with NOT_CONFIGURED before it can reach here,
       so the code at the end of that sentence is what proves a real request
       was attempted. */
    const { tree, blocks } = fixture(6, 7);
    await checkpointFor(store, tree, blocks);
    const moved = withMovedBoundary(tree, blocks);

    await noAuth(async () => {
        await expect(generateLabels({ power: "standard", tree: moved, blocks, slug: "test", checkpoints: store })).rejects.toThrow(
          /\[ai-not-set-up\]/,
        );
    });

    // And the control: unmoved, the same checkpoint resumes everything.
    await noAuth(async () => {
        const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: store });
        expect(run.resumed).toBe(run.batches);
    });
  });

  it("refuses an entry that does not answer for exactly this batch's blocks", () => {
    /* Belt and braces behind the fingerprint. `usableCheckpoint` can only ask
       whether an entry is well-formed; the coverage gate at the end only asks
       whether every block ended up with a label. Between them, an entry with one
       extra id would overwrite a neighbouring batch's label and the run would
       report success. */
    const { tree, blocks } = fixture(6, 7);
    const batch = planBatches(tree, blocks)[0]!;
    const exact = {
      fingerprint: "ff00",
      labels: Object.fromEntries(batch.blocks.map((b) => [b.id, "A label"])),
      record: { blocks: [], setStarts: [], inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, ms: 0 },
    };
    expect(coversExactly(exact, batch)).toBe(true);

    const extra = { ...exact, labels: { ...exact.labels, "spya-999999": "Not ours" } };
    expect(coversExactly(extra, batch)).toBe(false);

    const short = { ...exact, labels: { ...exact.labels } };
    delete short.labels[batch.blocks[0]!.id];
    expect(coversExactly(short, batch)).toBe(false);

    // Same count, one id swapped — the case a length check alone would miss.
    const swapped = { ...exact, labels: { ...short.labels, "spya-999999": "Not ours" } };
    expect(coversExactly(swapped, batch)).toBe(false);
  });

  it("keeps every entry it resumed from, because there is no delete on success", async () => {
    /**
     * **The three tests that used to sit here are gone with the thing they
     * tested**, and what replaced them is one sentence: nothing is deleted.
     *
     * They were *clears the checkpoint only when asked*, *will not delete a
     * checkpoint another run has claimed*, and *writes nothing at all when no
     * directory is given*. All three were about the whole-file format: one file
     * held every batch, so the unit of deletion was larger than the unit of
     * work, so a `runId` had to say whose file it was and `clearCheckpoint` had
     * to refuse somebody else's. One row per batch removes the hazard rather
     * than guarding it — there is nothing to delete on success, and retention is
     * the sweep's job (`scripts/checkpoints-sweep.ts`,
     * src/store/checkpoints.ts § Retention).
     *
     * The third one is now a type error rather than a test: `checkpoints` is
     * required, so a caller that means "remember nothing" says
     * `nullCheckpointStore()` and cannot say it by omission.
     */
    await noAuth(async () => {
      const { tree, blocks } = fixture(6, 7);
      const batches = await checkpointFor(store, tree, blocks);
      const before = store.entries.size;
      expect(before).toBe(batches.length);

      const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: store });
      expect(run.resumed).toBe(batches.length);
      /* Still every one of them, and not one written back either: a pure resume
         buys nothing, so it records nothing. */
      expect(store.entries.size).toBe(before);
      expect(store.calls.writes).toBe(batches.length);
    });
  });

  it("remembers nothing when handed a null store, and says so in the numbers", async () => {
    await noAuth(async () => {
      const { tree, blocks } = fixture(6, 7);
      /* The entries exist — in a store this run is not being given. So it goes
         to the model, and with no key that throws. Matched on the code, because
         a test that only asks "did it throw" passes just as happily when the
         throw came from somewhere else, and what it would then stop checking is
         whether the model was called. `[ai-not-set-up]` rather than the SDK's
         own "Could not resolve authentication method": src/anthropic-call.ts
         catches that and replaces it with NOT_CONFIGURED first. */
      await checkpointFor(store, tree, blocks);
      await expect(
        generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: nullCheckpointStore() }),
      ).rejects.toThrow(/\[ai-not-set-up\]/);
    });
  });

  it("does not let a broken store fail the run, because a saving is not a dependency", async () => {
    /* A store that throws must cost the *resume* and nothing else — otherwise a
       cache has become an outage, which is what a full `/tmp` used to do to the
       filesystem version. With no credentials the run still has to reach the
       model to prove it did not resume, so the throw here is the model's and
       not the store's. */
    await noAuth(async () => {
      const { tree, blocks } = fixture(6, 7);
      const angry: CheckpointStore = {
        read: async () => {
          throw new Error("the checkpoint store is on fire");
        },
        write: async () => {
          throw new Error("the checkpoint store is still on fire");
        },
      };
      await expect(
        generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: angry }),
      ).rejects.toThrow(/\[ai-not-set-up\]/);
    });
  });

  it("reports the cache estimate and the call count together", async () => {
    await noAuth(async () => {
        // A fully resumed run made no calls, so its zeros in the cache figures
        // mean nothing at all — which is exactly why `calls` is reported beside
        // `estimatedCacheable` rather than the flag being asked to carry it.
        const { tree, blocks } = fixture(6, 7);
        await checkpointFor(store, tree, blocks);
        const run = await generateLabels({ power: "standard", tree, blocks, slug: "test", checkpoints: store });
        /* Cacheable since Sonnet 5.5's 512 floor (plan 261009a) — and still
           meaningless here, which is the point of reporting `calls` beside it. */
        expect(run.estimatedCacheable).toBe(true);
        expect(run.calls).toBe(0);
        expect(run.cacheReadTokens).toBe(0);
    });
  });
});

describe("allOrStop, and the queue behaviour it depends on", () => {
  it("stops the rest as soon as one fails, and keeps that first error", async () => {
    let stopped = 0;
    const err = new Error("the 429 that ended the run");
    await expect(
      allOrStop(
        [Promise.resolve(1), Promise.reject(err), new Promise(() => {})],
        () => {
          stopped++;
        },
      ),
    ).rejects.toBe(err);
    expect(stopped).toBe(1);
  });

  it("does not call stop when everything succeeds", async () => {
    let stopped = 0;
    await expect(allOrStop([Promise.resolve("a"), Promise.resolve("b")], () => { stopped++; }))
      .resolves.toEqual(["a", "b"]);
    expect(stopped).toBe(0);
  });

  it("handles the failures that arrive after the first one", async () => {
    // If these were not already handled, Node would take the process down with
    // an unhandled rejection — from the path that is meant to be the tidy one.
    const rejections: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      rejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      const later = new Promise((_, reject) => setTimeout(() => reject(new Error("second")), 5));
      await expect(
        allOrStop([Promise.reject(new Error("first")), later], () => {}),
      ).rejects.toThrow("first");
      await new Promise((r) => setTimeout(r, 20));
      expect(rejections).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("p-queue settles a queued task's promise when the signal aborts", async () => {
    /* Pinning a claim about a dependency, not about our code — and it is the
       claim the whole fail-fast rests on. `queue.clear()` on its own leaves a
       cleared task's promise unsettled for ever, so `Promise.all` would wait on
       a batch that will never run and the process would hang rather than fail.
       The signal is what makes it settle. If a p-queue upgrade changed this,
       nothing else here would notice until a run hung in the dark. */
    const controller = new AbortController();
    const queue = new PQueue({ concurrency: 1 });
    let secondRan = false;
    const first = queue.add(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return "ran";
    });
    const queued = queue.add(
      async () => {
        secondRan = true;
        return "should never run";
      },
      { signal: controller.signal },
    );
    /* The abort-then-clear order the run itself uses, so the test exercises the
       sequence rather than one half of it. */
    controller.abort();
    queue.clear();
    await expect(queued).rejects.toThrow();
    await expect(first).resolves.toBe("ran");
    await queue.onIdle();
    // The rejection is not the whole claim: the callback must never run either,
    // or the "stop paying" half of fail-fast buys nothing.
    await new Promise((r) => setTimeout(r, 20));
    expect(secondRan).toBe(false);
  });
});
