// @vitest-environment jsdom
/**
 * **Structure's Figures view** (`?structure=figures`, Greg, spya-tkxu4g): every
 * figure, table and medium in reading order under its section, a press that
 * goes there, and the section being read marked.
 * docs/plans/261224f-structure-figures-submode.md.
 *
 * jsdom lays nothing out, so whether the list scrolls and fits is a browser
 * question; that it is asked to follow again when a hidden band returns is not.
 */
import { NuqsAdapter } from "nuqs/adapters/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { figuresOf } from "../src/figures.js";
import { blockIndex } from "../src/section-path.js";
import type { Article, Block, BlockId, NodeId, Tree, TreeNode } from "../src/types.js";
import { StructureBand } from "../src/web/modes/structure/StructureMode.js";
import { structureFrontier } from "../src/web/position.js";
import { figureGroups, NO_FIGURES, StructureFigures } from "../src/web/StructureFigures.js";
import { buildGeometry } from "../src/web/tree.js";
import { readerCss } from "./helpers/stylesheets.js";

const id = (n: number) => `spya-g${String(n).padStart(4, "0")}` as BlockId;
type Kind = "p" | "picture" | "captioned" | "table" | "video";
function block(kind: Kind, n: number): Block {
  const base = { id: id(n), words: 1, gistable: false, text: "" };
  switch (kind) {
    case "p":
      return { ...base, tag: "p", kind: "text", text: "words", html: "<p>words</p>", gistable: true };
    case "picture":
      return { ...base, tag: "figure", kind: "media", html: '<figure><img src="a.png"></figure>' };
    case "captioned":
      return {
        ...base,
        tag: "figure",
        kind: "media",
        html: '<figure><img src="b.png"><figcaption>Accuracy by group</figcaption></figure>',
      };
    case "table":
      return { ...base, tag: "table", kind: "other", html: "<table><tr><td>1</td></tr></table>" };
    case "video":
      return { ...base, tag: "figure", kind: "media", html: '<figure><video src="c.mp4"></video></figure>' };
  }
}

/** One part, whose sections are the given runs of blocks, each block its own untitled leaf. */
function build(sections: readonly { title: string; kinds: readonly Kind[] }[]): { tree: Tree; blocks: Block[] } {
  const blocks: Block[] = [];
  const nodes: Record<NodeId, TreeNode> = {};
  const kids: NodeId[] = [];
  sections.forEach(({ title, kinds }, s) => {
    const sid = `n-s${s}` as NodeId;
    const first = blocks.length;
    const leaves = kinds.map((kind) => {
      const n = blocks.length;
      blocks.push(block(kind, n));
      const lid = `n-b${n}` as NodeId;
      nodes[lid] = { id: lid, depth: 3, parent: sid, children: [], range: [id(n), id(n)], title: "", gist: "" };
      return lid;
    });
    nodes[sid] = {
      id: sid, depth: 2, parent: "n-p", children: leaves,
      range: [id(first), id(blocks.length - 1)], title, gist: "",
    };
    kids.push(sid);
  });
  const all: [BlockId, BlockId] = [id(0), id(blocks.length - 1)];
  nodes["n-p"] = { id: "n-p", depth: 1, parent: "n-r", children: kids, range: all, title: "Part", gist: "" };
  nodes["n-r"] = { id: "n-r", depth: 0, parent: null, children: ["n-p"], range: all, title: "Root", gist: "" };
  return { tree: { version: "1", generator: "test", slug: "t", rootId: "n-r", nodes }, blocks };
}

/* Two sections share a title on purpose. */
const WITH = build([
  { title: "Results", kinds: ["p", "table", "captioned"] },
  { title: "Results", kinds: ["p", "picture"] },
  { title: "Prose", kinds: ["p", "p"] },
  { title: "Coda", kinds: ["p", "video"] },
]);
const WITHOUT = build([{ title: "Prose", kinds: ["p", "p"] }]);

const observers: { cb: () => void; el: Element | null }[] = [];
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  /* jsdom has no `CSS.escape`; the ids here need no escaping. */
  vi.stubGlobal("CSS", { escape: (s: string) => s });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly entry: { cb: () => void; el: Element | null };
      constructor(cb: () => void) {
        this.entry = { cb, el: null };
        observers.push(this.entry);
      }
      observe(el: Element) { this.entry.el = el; }
      unobserve() {}
      disconnect() { this.entry.el = null; }
    },
  );
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  observers.length = 0;
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function band({ tree, blocks }: { tree: Tree; blocks: Block[] }, search = "", onJump: (id: BlockId) => void = () => {}) {
  window.history.replaceState(null, "", `/${search}`);
  const geometry = buildGeometry(tree, blocks);
  act(() =>
    root.render(
      <NuqsAdapter>
        <StructureBand
          slug="t"
          owner={false}
          article={{ tree, blocks, navLabelStatus: "ready" } as unknown as Article}
          leafDepth={geometry.leafDepth}
          frontier={structureFrontier(geometry, blocks)}
          layoutKey="k"
          supplementOf={geometry.supplementOf}
          arcByRow={null}
          proseBeside
          rootFontPx={16}
          onJump={onJump}
        />
      </NuqsAdapter>,
    ),
  );
}
const chip = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) => b.textContent?.startsWith(name));
const rows = () => [...host.querySelectorAll<HTMLButtonElement>(".struct-figs-go")];

describe("the band", () => {
  it("lists every figure, table and medium in order, and nothing else", () => {
    band(WITH, "?structure=figures");
    expect(rows().map((r) => r.querySelector(".fig-label-text")?.textContent)).toEqual([
      "Table 1",
      "Accuracy by group",
      "Figure 2",
      "Media 1",
    ]);
    expect(host.querySelector(".struct-grid, .outln-list")).toBeNull();
  });

  it("goes to the figure pressed", () => {
    const jump = vi.fn();
    band(WITH, "?structure=figures", jump);
    act(() => rows()[2]!.click());
    expect(jump.mock.calls).toEqual([[id(4)]]);
  });

  it("offers the chip with its count, and opens from it", async () => {
    band(WITH);
    expect(chip("Figures")?.textContent).toBe("Figures 4");
    act(() => chip("Figures")!.click());
    expect(rows()).toHaveLength(4);
    /* nuqs writes the address on a tick of its own; let it, or the next test gets it. */
    await vi.waitFor(() => expect(window.location.search).toBe("?structure=figures"));
  });

  it("does not offer the chip on an article with none", () => {
    band(WITHOUT);
    expect(chip("Fisheye")).toBeDefined();
    expect(chip("Figures")).toBeUndefined();
  });

  it("says so when a link opens it on an article with none, and keeps the way out", async () => {
    band(WITHOUT, "?structure=figures");
    expect(host.textContent).toContain(NO_FIGURES);
    expect(chip("Figures")?.getAttribute("aria-checked")).toBe("true");
    act(() => chip("Fisheye")!.click());
    expect(host.textContent).not.toContain(NO_FIGURES);
    await vi.waitFor(() => expect(window.location.search).toBe(""));
  });

  it("keeps a provisional-tree notice on its own line below the view chips", () => {
    band({ ...WITH, tree: { ...WITH.tree, provisional: "headings" } }, "?structure=figures");
    const head = host.querySelector<HTMLElement>(".band-head")!;
    expect(head.querySelector(".struct-notice")).not.toBeNull();
    /* jsdom cannot lay out flex rows. Check that the real header is covered by
       the wrapping rule: a full-width notice in a nowrap row crushes the chips. */
    const css = readerCss().replace(/\/\*[\s\S]*?\*\//g, "");
    const wraps = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].some(
      ([, selector, declarations]) =>
        selector!.includes(".band-head") && /flex-wrap\s*:\s*wrap\s*[;}]/.test(`${declarations};`) &&
        head.matches(selector!.trim()),
    );
    expect(wraps).toBe(true);
  });
});

describe("figureGroups", () => {
  const groupsOf = ({ tree, blocks }: { tree: Tree; blocks: Block[] }) =>
    figureGroups(figuresOf(blocks), blockIndex(blocks), tree);

  it("groups by section, not by title", () => {
    expect(groupsOf(WITH).map((g) => [g.section, g.figures.length])).toEqual([
      ["n-s0", 2],
      ["n-s1", 1],
      ["n-s3", 1],
    ]);
    expect(groupsOf(WITH)[0]!.place.map((s) => s.title)).toEqual(["Part", "Results"]);
  });

  it("keeps figures the tree names no section for, in one group", () => {
    const { tree, blocks } = WITH;
    /* A headings tree's untitled blocks, straight under the root. */
    const nodes: Record<NodeId, TreeNode> = {};
    const kids = blocks.map((b, n) => {
      const lid = `n-b${n}` as NodeId;
      nodes[lid] = { id: lid, depth: 1, parent: "n-r", children: [], range: [b.id, b.id], title: "", gist: "" };
      return lid;
    });
    nodes["n-r"] = { ...tree.nodes["n-r"]!, children: kids };
    const flat = groupsOf({ tree: { ...tree, nodes }, blocks });
    expect(flat.map((g) => [g.section, g.figures.length])).toEqual([[null, 4]]);
    /* And ranges that cover nothing. */
    nodes["n-r"] = { ...nodes["n-r"]!, children: [] };
    expect(groupsOf({ tree: { ...tree, nodes }, blocks }).map((g) => g.figures.length)).toEqual([4]);
  });
});

describe("where the reader is", () => {
  const figures = figuresOf(WITH.blocks);
  function panel(focusRow: number, tree = WITH.tree) {
    act(() =>
      root.render(
        <StructureFigures
          surfaceRef={null}
          head={null}
          figures={figures}
          blocks={WITH.blocks}
          tree={tree}
          focusRow={focusRow}
          onJump={() => {}}
        />,
      ),
    );
  }
  const marked = () => [...host.querySelectorAll('[aria-current="location"]')].map((h) => h.closest("section")?.dataset.follow);

  it("marks the section being read, and no other of the same name", () => {
    panel(3);
    expect(marked()).toEqual(["n-s1"]);
  });

  it("marks nothing in a section without figures", () => {
    panel(5);
    expect(marked()).toEqual([]);
  });

  it("keeps the current group in view after a visible list resizes", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    panel(7);
    const box = host.querySelector<HTMLElement>(".struct-figs-scroll")!;
    const target = box.querySelector<HTMLElement>('[data-follow="n-s3"]')!;
    let width = 300;
    let height = 200;
    let top = 100;
    Object.defineProperty(box, "clientWidth", { configurable: true, get: () => width });
    Object.defineProperty(box, "clientHeight", { configurable: true, get: () => height });
    const rect = (from: number, to: number) => ({ top: from, bottom: to, height: to - from }) as DOMRect;
    box.getBoundingClientRect = () => rect(0, height);
    target.getBoundingClientRect = () => rect(top - box.scrollTop, top + 40 - box.scrollTop);
    const resize = () => act(() => {
      for (const o of observers) if (o.el === box) o.cb();
    });
    resize();
    expect(box.scrollTop).toBe(0);

    /* A narrower, shorter list rewraps the captions before this group. Its
       section and data did not change, but its heading is now offscreen. */
    width = 150;
    height = 100;
    top = 500;
    resize();
    expect(target.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    expect(target.getBoundingClientRect().bottom).toBeLessThanOrEqual(height);

    /* A bar sliding changes only the height, and leaves a list scrolled by hand alone. */
    box.scrollTop = 0;
    height = 140;
    resize();
    expect(box.scrollTop).toBe(0);
  });

  it("follows again when a hidden band comes back, and when the tree is replaced", () => {
    panel(7);
    const box = host.querySelector<HTMLElement>(".struct-figs-scroll")!;
    const target = box.querySelector<HTMLElement>('[data-follow="n-s3"]')!;
    let height = 100;
    Object.defineProperty(box, "clientHeight", { configurable: true, get: () => height });
    const rect = (top: number, bottom: number) => ({ top, bottom, height: bottom - top }) as DOMRect;
    box.getBoundingClientRect = () => rect(0, height);
    const measured = vi.fn(() => rect(500, 540));
    target.getBoundingClientRect = measured;
    const resize = () => act(() => {
      for (const o of observers) if (o.el === box) o.cb();
    });

    height = 0;
    resize();
    measured.mockClear();
    height = 100;
    resize();
    expect(measured).toHaveBeenCalled();

    measured.mockClear();
    panel(7, { ...WITH.tree });
    expect(measured).toHaveBeenCalled();
  });
});
