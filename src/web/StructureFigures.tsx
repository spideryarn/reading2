/**
 * **Structure's Figures view: every figure, table and medium in the article, as
 * one list under the sections they are in.** Greg, 2026-11-24 (spya-tkxu4g):
 *
 * > Add a submode to the structure mode for media that just provides a list of
 * > all of the figures and tables.
 *
 * docs/plans/261224f-structure-figures-submode.md. An index, where Skim's
 * Figures (modes/skim/FiguresWalk.tsx) is a walk with a current stop. The
 * figures are `figuresOf(blocks)` (src/figures.ts): no model call.
 */
import { type Ref, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Figure } from "../figures.js";
import { blockIndex, sectionNodesOf } from "../section-path.js";
import type { Block, BlockId, NodeId, Tree } from "../types.js";
import { FigureLabel, figureLabel } from "./FigureLabel.js";
import { FOLLOW_ATTR, useFollow } from "./follow.js";
import { jumpToRow } from "./fold.js";
import { ModeSurface } from "./ModeSurface.js";
import { type PlaceStep, PlaceSteps } from "./PlacePath.js";
import { titleVoice } from "./tree.js";

export const NO_FIGURES = "No figures or tables in this article.";

/** Consecutive figures in one section. `section` is `null` when the tree names none for them. */
export interface FigureGroup {
  section: NodeId | null;
  place: readonly PlaceStep[];
  figures: readonly Figure[];
}

/**
 * The named sections a block is in, and the deepest one's id. **Blank titles
 * are dropped**: a tree built from the document's headings can hold blocks
 * straight under the root, each its own untitled node (heading-tree.ts), and a
 * blank heading per figure would say nothing (GPT Sol, plan review).
 */
function placeOf(
  id: BlockId,
  index: ReadonlyMap<string, number>,
  tree: Tree,
): Pick<FigureGroup, "section" | "place"> {
  const named = sectionNodesOf(id, index, tree).filter((node) => node.title.trim() !== "");
  return {
    section: named.at(-1)?.id ?? null,
    place: named.map((node) => ({ title: node.title, voice: titleVoice(node) })),
  };
}

/** Grouped by node id, not by title: two sections may share one. */
export function figureGroups(
  figures: readonly Figure[],
  index: ReadonlyMap<string, number>,
  tree: Tree,
): FigureGroup[] {
  const out: (FigureGroup & { figures: Figure[] })[] = [];
  for (const figure of figures) {
    const { section, place } = placeOf(figure.blockId, index, tree);
    const last = out.at(-1);
    if (last && last.section === section) last.figures.push(figure);
    else out.push({ section, place, figures: [figure] });
  }
  return out;
}

export function StructureFigures({
  surfaceRef,
  head,
  figures,
  blocks,
  tree,
  focusRow,
  onJump,
}: {
  /** `StructureBand` measures the band to choose a face, and goes on doing so here. */
  surfaceRef: Ref<HTMLElement>;
  head: ReactNode;
  figures: readonly Figure[];
  blocks: readonly Block[];
  tree: Tree;
  /** The first row of the section the reader is in (`useColumnContext`). */
  focusRow: number;
  onJump(id: BlockId): void;
}) {
  const index = useMemo(() => blockIndex(blocks), [blocks]);
  const groups = useMemo(() => figureGroups(figures, index, tree), [figures, index, tree]);
  const focus = blocks[focusRow];
  const here = focus ? placeOf(focus.id, index, tree).section : null;

  const scroller = useRef<HTMLDivElement>(null);
  /* A new width rewraps the captions above the current group and can move it out
     of view, and a phone band returns from `display: none` at its old scroll
     with the reader somewhere else (StructureListPanel.tsx § follow-along): both are
     reasons to follow again. **A new height is not**: a sliding bar changes it,
     and would take a list the reader had scrolled by hand off them. */
  const [size, setSize] = useState("");
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize(`${el.clientWidth}:${el.clientHeight > 0}`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useFollow(scroller, here, [size, groups]);

  return (
    <ModeSurface label="Structure" feature="struct-figs" mode="structure" head={head} ref={surfaceRef}>
      <div className="struct-figs-scroll" ref={scroller}>
        {groups.length === 0 ? (
          <p className="struct-empty">{NO_FIGURES}</p>
        ) : (
          groups.map((group) => {
            const now = group.section !== null && group.section === here;
            return (
              <section
                key={group.figures[0]!.blockId}
                className={`struct-figs-group${now ? " now" : ""}`}
                {...(group.section === null ? {} : { [FOLLOW_ATTR]: group.section })}
              >
                {group.section !== null && (
                  <h3 className="struct-figs-place" aria-current={now ? "location" : undefined}>
                    <PlaceSteps place={group.place} />
                  </h3>
                )}
                <ul className="struct-figs-list">
                  {group.figures.map((figure) => (
                    <li key={figure.blockId}>
                      <button
                        type="button"
                        className="struct-figs-go"
                        onClick={() =>
                          jumpToRow({ blockId: figure.blockId, startRow: figure.row, endRow: figure.row }, onJump)
                        }
                      >
                        <FigureLabel
                          kind={figure.kind}
                          captioned={figure.caption !== null}
                          {...figureLabel(figure)}
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </ModeSurface>
  );
}
