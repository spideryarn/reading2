// @vitest-environment jsdom
/**
 * **The chip that says where the reader jumped from, and when it is not there.**
 *
 * Stage A put a stamp on the entry a jump pushes (tests/jump-history.test.ts);
 * this is the half the reader can see. Stage B of
 * docs/plans/260906g-back-to-where-you-jumped-from.md.
 *
 * Three things here are not obvious and each has a test of its own:
 *
 *  - **The chip is drawn from `history.state`, not from the address.** Two
 *    entries can share a URL and differ only in the stamp, so a store keyed on
 *    `pathname + search` — which is what `useAddress` is — would leave the chip
 *    on screen after the stamp had gone. GPT Sol F6, 2026-09-06. § notices a
 *    stamp being stripped at an unchanged URL is that case, and it is the one
 *    that would otherwise ship looking fine.
 *  - **There is no hide rule.** The chip lives exactly as long as the entry's
 *    stamp: no distance, no section equality, nothing inferred. GPT Sol F2.
 *  - **Dismissal is a replace, not a push.** It takes the stamp off the entry
 *    the reader is standing on and adds nothing to the stack, or the escape
 *    from the chip would itself need a press of Back. GPT Sol F12.
 *  - **A press moves the position and nothing else** (Greg, spya-q3dfmw):
 *    it pushes today's address with `?at=` changed, so a mode opened or
 *    closed since the jump stays as it is. § pressing the chip leaves the
 *    modes alone, and docs/plans/261008g-….
 */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { throttle, useQueryState } from "nuqs";
import { enableHistorySync, NuqsAdapter } from "nuqs/adapters/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Block, BlockId, NodeId } from "../src/types.js";
import {
  armJump,
  clearArmedJump,
  isJumpArmed,
  readStamp,
} from "../src/web/jump-history.js";
import { beginJump, beginReturn } from "../src/web/keynav.js";
import { atParam } from "../src/web/params.js";
import type { Section } from "../src/web/position.js";
import { RETURN_CHIP_MS, ReturnChip } from "../src/web/ReturnChip.js";
import {
  dismissJumpOrigin,
  onAddressChange,
  watchHistoryWrites,
} from "../src/web/router.js";

/**
 * **The press's move, recorded rather than performed.** jsdom has no layout and
 * no `CSS.escape`, and what matters here is that the press moves the page
 * itself, unconditionally, to the origin (keynav.ts § `beginReturn`, GPT Sol's
 * second finding on 261008g) — not how scroll.ts does it.
 */
const moves = vi.hoisted(() => ({ list: [] as string[] }));
vi.mock("../src/web/scroll.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/web/scroll.js")>();
  return {
    ...real,
    scrollToBlock: (id: string) => void moves.list.push(id),
    scrollToTop: () => void moves.list.push("top"),
  };
});

/* main.tsx's order — nuqs patches first, so ours is the outer wrapper. Both are
   idempotent; a second patch would double every event. */
enableHistorySync();
watchHistoryWrites();

/* Ids in the shape this app mints, because `readStamp` validates them and a
   fixture id it rejects would make every assertion pass for the wrong reason.
   The alphabet drops `1`, `i`, `l` and `o` (src/ids.ts), so a row is spelled
   `a` for 0 through `k` for 9 — row 15 is `spya-parabf`. */
const DIGITS = "abcdefghjk";
const block = (row: number) =>
  `spya-para${String(row)
    .padStart(2, "0")
    .split("")
    .map((d) => DIGITS.charAt(Number(d)))
    .join("")}` as BlockId;

const BLOCKS: Block[] = Array.from({ length: 30 }, (_, i) => ({
  id: block(i),
  tag: "p",
  kind: "text",
  text: `para ${i}`,
  words: 2,
  html: `<p>para ${i}</p>`,
  gistable: true,
}));

/** Three sections over those thirty blocks, in `buildSections`'s shape. */
const SECTIONS: Section[] = [
  { row: 0, blockId: block(0), nodeId: "n0001" as NodeId, title: "Where it opens", titleVoice: "ai" },
  { row: 12, blockId: block(12), nodeId: "n0002" as NodeId, title: "The middle bit", titleVoice: "ai" },
  { row: 24, blockId: block(24), nodeId: "n0003" as NodeId, title: "How it ends", titleVoice: "ai" },
];

const ROW_OF: ReadonlyMap<BlockId, number> = new Map(BLOCKS.map((b, i) => [b.id, i]));

/** A block id in the right shape that this thirty-block article does not have. */
const GHOST = block(99);

const TOP = { kind: "top" } as const;
const at = (id: BlockId) => ({ kind: "block", blockId: id }) as const;

let host: HTMLDivElement;
let root: Root;

/**
 * The scroll spy's write, queued behind `atParam`'s 300ms debounce.
 *
 * Mounted beside the chip because dismissal has to be shown *not* to cancel it
 * (§ does not cancel a position write). A real `useQueryState` rather than a
 * stand-in, since the whole finding is about nuqs's own queue.
 */
let queueAt: (id: BlockId) => void = () => {};

/** A deliberate position push, through the same nuqs queue as a jump or return. */
let pushAt: (id: BlockId) => void = () => {};

/** The scroll spy's replace once its debounce enters nuqs's global queue. */
let replaceAtNow: (id: BlockId) => void = () => {};

/** How many times the chip's `onReturn` has run — by a click or by Backspace. */
let presses = 0;

/** A mode parameter queued the way the Dock's press queues one. */
let queueMode: (mode: string) => void = () => {};

function Harness(): ReactNode {
  const [, set] = useQueryState("at", atParam);
  const [, setMode] = useQueryState("mode");
  queueAt = (id) => void set(id);
  pushAt = (id) => void set(id, { history: "push", limitUrlUpdates: throttle(0) });
  replaceAtNow = (id) => void set(id, { history: "replace", limitUrlUpdates: throttle(0) });
  queueMode = (mode) => void setMode(mode, { history: "push" });
  /* `useReadingPosition`'s `returnToOrigin`, less the `synced` bookkeeping that
     only matters to its restore effect, which is not mounted here. */
  const onReturn = () => {
    presses += 1;
    void beginReturn((id) => void set(id, { history: "push", limitUrlUpdates: throttle(0) }));
  };
  return createElement(ReturnChip, { sections: SECTIONS, rowOf: ROW_OF, onReturn });
}

function mount(): void {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(NuqsAdapter, null, createElement(Harness))));
}

const chip = () => host.querySelector(".return-chip");
/** What the return button itself says, whitespace collapsed, less its ⌫ hint. */
const label = () => {
  const go = host.querySelector(".return-chip-go")?.cloneNode(true) as HTMLElement | undefined;
  if (!go) return null;
  for (const hint of go.querySelectorAll(".return-chip-key")) hint.remove();
  return go.textContent?.replace(/\s+/g, " ").trim() ?? null;
};

/**
 * A jump, as the wrapper sees one: arm the origin, then push the destination.
 * Straight `history.pushState`, which is what nuqs's flush eventually calls.
 */
function jumped(origin: typeof TOP | ReturnType<typeof at>, target: BlockId): void {
  armJump({
    pathname: location.pathname,
    /* The whole address at the moment of arming — the arm belongs to a moment
       rather than to a page (jump-history.ts § `from`, GPT Sol F14). */
    from: location.pathname + location.search,
    origin,
    target,
  });
  /* Today's address with `?at=` changed, as `setAt` would write it: a jump
     leaves `?mode=` and the rest as they are. */
  const next = new URLSearchParams(location.search);
  next.set("at", target);
  act(() => history.pushState(history.state, "", `/read/x?${next.toString()}`));
}

/** Step back one entry and wait for the browser to actually be there. */
async function goBack(): Promise<void> {
  await traversed(() => history.back());
}

/** And forward, for the sequences that walk both ways. */
async function goForward(): Promise<void> {
  await traversed(() => history.forward());
}

/**
 * Press the chip, and wait for its push to land.
 *
 * The press goes through nuqs's queue (keynav.ts § `beginReturn`), which
 * flushes on a later task even at `throttle(0)`, so asserting straight after
 * the click would read the address before the write.
 */
async function pressChip(): Promise<void> {
  await act(async () => {
    const written = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        stop();
        reject(new Error("the return's nuqs push did not land within one second"));
      }, 1000);
      const stop = onAddressChange(() => {
        clearTimeout(timer);
        stop();
        resolve();
      });
    });
    host.querySelector<HTMLButtonElement>(".return-chip-go")?.click();
    await written;
  });
}

/**
 * Any traversal, awaited properly.
 *
 * `history.go` is asynchronous in every implementation — it queues the
 * traversal and fires `popstate` later — so asserting straight after the call
 * reads the entry the reader is *leaving*. Every one of these sequences would
 * pass against a chip that went back the wrong number of entries if the wait
 * were missing, which is the shape silent-success.md is about.
 */
async function traversed(act_: () => void): Promise<void> {
  const landed = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  await act(async () => {
    act_();
    await landed;
  });
}

/** Where a landed entry says the reader is. */
const atNow = () => new URLSearchParams(location.search).get("at");

/** An ordinary same-article push: a mode pill, a column toggle, a sort. */
function viewChanged(search: string): void {
  act(() => history.pushState(history.state, "", `/read/x?${search}`));
}

beforeEach(() => {
  moves.list = [];
  presses = 0;
  history.replaceState(null, "", "/read/x");
  clearArmedJump();
  /* A same-path replace preserves the stamp on purpose, so resetting the
     address is not enough to reset the *entry* — the previous test's origin
     rides in and the chip is already up. GPT Sol F27, 2026-09-06. */
  dismissJumpOrigin();
  document.body.replaceChildren();
  mount();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/* ---------------------------------------------------------------- the gate -- */

describe("when the chip is drawn", () => {
  it("draws nothing on an entry with no stamp", () => {
    expect(chip()).toBeNull();
  });

  it("draws on the entry a jump stamped", () => {
    jumped(at(block(15)), block(25));
    expect(chip()).not.toBeNull();
  });

  /**
   * **Not while a jump is in flight**, which is a window of 50ms here and up to
   * 320ms on an older Safari — the gap between the reader asking and nuqs
   * flushing the push that records it.
   *
   * In that gap the page is already scrolling towards the new destination while
   * the entry underneath still describes the *previous* jump. The chip would
   * name the previous origin, and a reader who pressed it would go back one
   * place further than they meant **and** cancel the jump they had just asked
   * for. GPT Sol F19, 2026-09-06 — reproduced against nuqs 2.10.0 before this
   * was written.
   */
  it("draws nothing while a jump is in flight", () => {
    jumped(at(block(15)), block(25));
    expect(chip()).not.toBeNull();
    /* The second jump: armed, and its push not yet flushed. */
    act(() =>
      armJump({
        pathname: location.pathname,
        from: location.pathname + location.search,
        origin: at(block(25)),
        target: block(2),
      }),
    );
    expect(chip()).toBeNull();
  });

  /** And it comes back, saying the new thing, once that push lands. */
  it("draws again on the entry the flight lands on", () => {
    jumped(at(block(15)), block(25));
    jumped(at(block(25)), block(2));
    expect(label()).toBe("↩ back to How it ends");
  });

  /**
   * **F6: two entries can share a URL and differ only in the stamp.** A store
   * snapshotting `pathname + search` — `useAddress` — is equal across the write
   * below, so a chip drawn from the address would stay on screen with nothing
   * behind it. This is the case that would otherwise ship looking fine.
   *
   * **It is driven by a dismissal since 2026-09-16.** It used to be driven by a
   * same-URL *push*, which no longer strips anything: a push that stays on this
   * article now carries the way back one entry further rather than throwing it
   * away (§ a push that does not move the reader). A dismissal is the same
   * event for this test's purposes and a sharper one — the address is
   * byte-for-byte identical, because nothing but the state changed at all.
   */
  it("notices a stamp being stripped at an unchanged URL", () => {
    jumped(at(block(15)), block(25));
    const before = location.pathname + location.search;
    expect(chip()).not.toBeNull();
    act(() => dismissJumpOrigin());
    expect(location.pathname + location.search).toBe(before);
    expect(chip()).toBeNull();
  });

  /**
   * **And `<html>` says so while it is drawn**, for the room the strip above
   * the Dock keeps for it (dock.css § `--return-chip-h`) — `data-return-chip`,
   * which was `:root:has(.return-chip)` until 2026-10-29 (root-flags.ts, plan
   * 261029k). The other chip, `BandBackChip`, holds the same flag:
   * tests/band-back-chip-flag.test.tsx.
   */
  it("holds data-return-chip exactly while it is drawn", () => {
    const flag = () => document.documentElement.hasAttribute("data-return-chip");
    expect(chip()).toBeNull();
    expect(flag()).toBe(false);
    jumped(at(block(15)), block(25));
    expect(chip()).not.toBeNull();
    expect(flag()).toBe(true);
    act(() => dismissJumpOrigin());
    expect(chip()).toBeNull();
    expect(flag(), "the chip went and its room stayed").toBe(false);
  });

  /** Pressing Back is the ordinary way out, and it fires only `popstate`. */
  it("goes away when the reader presses Back", async () => {
    jumped(at(block(15)), block(25));
    await act(async () => await goBack());
    expect(chip()).toBeNull();
  });

  /**
   * A stamp minted before the article was re-extracted names a block that is
   * no longer there. `scrollToBlock` would give it the same graceful nothing a
   * stale `?at=` gets; a chip that did nothing when pressed is worse than no
   * chip.
   */
  it("draws nothing for a stamp naming a block this article does not have", () => {
    jumped(at(GHOST), block(25));
    expect(readStamp(history.state)).toEqual({ origin: at(GHOST), earlier: [] });
    expect(chip()).toBeNull();
  });
});

/* ------------------------------------------- the same place, another view -- */

/**
 * **A push that changes how the reader is looking, not where they are.**
 *
 * Sentry SPIDERYARN-READING2-41, 2026-09-12, and
 * docs/plans/260916a-back-to-where-you-were-survives-a-mode-change.md. Greg:
 * *"we have a kind of back to X thing. But I don't know if I always …"*.
 *
 * On a window too narrow for the band and the prose to share it, the band
 * **covers** the article (`.reader.band-covers`, narrow-window.css § a band
 * with no room). So a reader who taps a citation on a phone has jumped to a
 * paragraph they cannot see, and the only way to see it is to leave the mode —
 * which is `?mode=`, a push. Until this stage that push threw the way back
 * away, so on a phone the chip was gone every time it was needed.
 *
 * The old rule — *the reader taking the stack onwards strips the stamp* — is
 * replaced here. The wrapper deliberately asks only whether the pathname is
 * unchanged; `?at=` is section-granular and debounced, so it cannot prove
 * whether the reader physically moved.
 */
describe("another pushed view of the same article", () => {
  it("keeps the way back when the reader only changes mode", () => {
    jumped(at(block(15)), block(25));
    act(() =>
      history.pushState(history.state, "", `/read/x?at=${block(25)}&mode=sources`),
    );
    expect(label()).toBe("↩ back to The middle bit");
  });

  it("keeps it across a cols toggle too — the same rule, not a second one", () => {
    jumped(at(block(15)), block(25));
    act(() => history.pushState(history.state, "", `/read/x?at=${block(25)}&cols=0,2`));
    expect(chip()).not.toBeNull();
  });

  /**
   * **Even a push that changes `?at=`**, and this is the case that says the rule
   * is about the *stack* rather than about the page.
   *
   * The first draft of this change carried the stamp only when `?at=` was
   * unchanged — "the reader has not moved". GPT Sol refused it: `?at=` names a
   * section and deliberately holds still while the reader moves inside one
   * (position.ts), and its write is debounced, so the same gesture would keep
   * or lose the chip depending on what had flushed. A depth is not a claim
   * about where the reader is; it is a count of entries, and a push adds one
   * whatever it changed. So there is nothing here to get wrong.
   *
   * No unarmed push in the app writes a different `?at=` today — `jumpTo` is
   * the only thing that pushes one, and an armed jump takes this branch's place
   * with a fresh origin. The case is pinned anyway, because "no caller does
   * this" is a fact about today and the arithmetic has to be right regardless.
   */
  it("keeps it even when the push names a different block", () => {
    jumped(at(block(15)), block(25));
    act(() => history.pushState(history.state, "", `/read/x?at=${block(2)}`));
    expect(label()).toBe("↩ back to The middle bit");
  });

  /** And a push out of the article is not a view of it at all: the label names
      a section of *this* piece, and `history.go` from another document is not
      an offer this chip can make. */
  it("drops it when the push leaves this article", () => {
    jumped(at(block(15)), block(25));
    act(() => history.pushState(history.state, "", `/read/y?at=${block(25)}`));
    expect(chip()).toBeNull();
  });
});

/* ------------------------------------------- the stamp survives the wander -- */

/**
 * **Walked rather than asserted at one step**, as GPT Sol asked of the depth
 * on 2026-09-16 (*"they would all remain green with several of these
 * invariants broken"*). The depth is gone (261008g) but the claim is the same:
 * one press lands the reader where the label says, however they wandered the
 * stack first.
 */
describe("however the reader wanders the stack", () => {
  it("comes home in one press after two more view changes", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    viewChanged(`at=${block(25)}&mode=sources`);
    viewChanged(`at=${block(25)}&mode=sources&sort=1`);
    expect(label()).toBe("↩ back to The middle bit");

    await pressChip();
    expect(atNow()).toBe(block(15));
  });

  it("counts from where the reader is, not from where they have been", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    viewChanged(`at=${block(25)}&mode=sources`);
    await goBack();
    viewChanged(`at=${block(25)}&sort=1`);

    await pressChip();
    expect(atNow()).toBe(block(15));
    expect(new URLSearchParams(location.search).get("sort")).toBe("1");
  });

  it("survives a step back and forward again", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    viewChanged(`at=${block(25)}&mode=sources`);
    await goBack();
    await goForward();

    expect(label()).toBe("↩ back to The middle bit");
    await pressChip();
    expect(atNow()).toBe(block(15));
  });

  /**
   * **Dismissal is about one entry.** It is a replace, so the entry further on
   * keeps its own stamp.
   */
  it("is unmoved by a dismissal on an entry the reader has left", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    viewChanged(`at=${block(25)}&mode=sources`);
    await goBack();
    act(() => host.querySelector<HTMLButtonElement>(".return-chip-close")?.click());
    expect(chip()).toBeNull();

    await goForward();
    expect(label()).toBe("↩ back to The middle bit");
    await pressChip();
    expect(atNow()).toBe(block(15));
  });
});

/* --------------------------------------------------------------- the label -- */

describe("what the chip says", () => {
  /** The section containing the block, not the block's own id — the title is
      what a reader can recognise, and `?at=` is not it. */
  it("names the section the origin block sits inside", () => {
    jumped(at(block(15)), block(25));
    expect(label()).toBe("↩ back to The middle bit");
  });

  it("names the section a block starts, when the origin is that first block", () => {
    jumped(at(block(24)), block(2));
    expect(label()).toBe("↩ back to How it ends");
  });

  /**
   * **The top of the article is not a section** — GPT Sol F8. Naming the first
   * section here would promise the reader a heading and give them the masthead.
   */
  it("says the beginning rather than a section, for a top origin", () => {
    jumped(TOP, block(25));
    expect(label()).toBe("↩ back to the beginning");
  });
});

/* ------------------------------------------------------------- the presses -- */

describe("pressing the chip", () => {
  /**
   * **F12.** After a jump, ordinary scrolling goes on replacing the entry and
   * preserving its stamp, so the chip can sit on a phone for the rest of a
   * long session. The escape is one the reader asks for — an inferred hide
   * rule is what F2 refused — and it must not cost a history entry, or leaving
   * the chip would itself need a press of Back.
   */
  it("dismisses by stripping the stamp, without adding an entry", () => {
    jumped(at(block(15)), block(25));
    const entries = history.length;
    const address = location.pathname + location.search;
    act(() => host.querySelector<HTMLButtonElement>(".return-chip-close")?.click());
    expect(readStamp(history.state)).toBeNull();
    expect(chip()).toBeNull();
    expect(history.length).toBe(entries);
    expect(location.pathname + location.search).toBe(address);
  });

  /** Dismissal is about this entry only: Back still lands where it did. */
  it("leaves the entry it came from alone", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    act(() => host.querySelector<HTMLButtonElement>(".return-chip-close")?.click());
    await act(async () => await goBack());
    expect(new URLSearchParams(location.search).get("at")).toBe(block(15));
  });

  /**
   * **And it must not cancel a write somebody else had queued.**
   *
   * The captured `replaceState` is nuqs's own wrapper, and that wrapper runs
   * `sync()` — which resets nuqs's update queue before it notices the search
   * string has not changed — for any write not marked `__nuqs__`. So dismissing
   * while the scroll spy's 300ms `?at=` replace was still pending threw that
   * write away, and nothing retried it: `synced.current` had already moved on.
   * The address went on naming the section the reader had left, which a reload
   * or a shared link would then return to. GPT Sol F20, 2026-09-06.
   */
  it("does not cancel a position write that was queued when it was pressed", async () => {
    jumped(at(block(15)), block(25));
    /* A queued nuqs write, exactly as the scroll spy makes one. */
    act(() => void queueAt(block(28)));
    act(() => host.querySelector<HTMLButtonElement>(".return-chip-close")?.click());
    expect(readStamp(history.state)).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(new URLSearchParams(location.search).get("at")).toBe(block(28));
  });
});

/* ------------------------------------------------- the modes stay as they are -- */

/**
 * **Pressing the chip moves the reading position and nothing else** — Greg,
 * 2026-10-08 (spya-q3dfmw): *"I think it would be better if it just changed
 * the position, and so if I changed modes since, those modes would stay as they
 * are currently."* Until then the press was `history.go(-depth)`, which brought
 * back the whole address the jump left, `?mode=` included.
 * docs/plans/261008g-the-way-back-chip-moves-the-position-and-leaves-the-modes-alone.md.
 *
 * The press is a push of today's address with `?at=` changed. It has no
 * `popstate`; `pressChip` waits for the wrapper's history-write notification.
 */
describe("pressing the chip leaves the modes alone", () => {
  const param = (name: string) => new URLSearchParams(location.search).get(name);

  it("keeps a mode opened since the jump, and moves only ?at=", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    viewChanged(`at=${block(25)}&mode=sources`);
    const entries = history.length;
    await pressChip();
    expect(param("mode")).toBe("sources");
    expect(param("at")).toBe(block(15));
    expect(moves.list).toEqual([block(15)]);
    /* A deliberate act pushes (url-state.md § Position replaces history). */
    expect(history.length).toBe(entries + 1);
  });

  it("keeps a mode closed since the jump closed", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}&mode=glossary`);
    jumped(at(block(15)), block(25));
    viewChanged(`at=${block(25)}`);
    await pressChip();
    expect(param("mode")).toBeNull();
    expect(param("at")).toBe(block(15));
  });

  it("returns to the top by removing ?at=, and keeps the mode", async () => {
    jumped(TOP, block(25));
    viewChanged(`at=${block(25)}&mode=quotes`);
    await pressChip();
    expect(param("at")).toBeNull();
    expect(param("mode")).toBe("quotes");
    expect(moves.list).toEqual(["top"]);
  });

  it("goes away after the only journey is undone", async () => {
    jumped(at(block(15)), block(25));
    await pressChip();
    expect(chip()).toBeNull();
    expect(readStamp(history.state)).toBeNull();
  });

  /** The dropdown Greg imagined (260906g), now without travelling the stack. */
  it("unwinds two journeys in order, with the mode kept throughout", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    viewChanged(`at=${block(25)}&mode=sources`);
    jumped(at(block(25)), block(2));
    expect(label()).toBe("↩ back to How it ends");

    await pressChip();
    expect(param("at")).toBe(block(25));
    expect(param("mode")).toBe("sources");
    expect(label()).toBe("↩ back to The middle bit");

    await pressChip();
    expect(param("at")).toBe(block(15));
    expect(param("mode")).toBe("sources");
    expect(chip()).toBeNull();
  });

  /**
   * **A mode pressed a moment before the chip still opens** — GPT Sol's first
   * finding on the plan. nuqs had the mode queued and had not written it yet;
   * a raw history push would have aborted it and copied the address from
   * before it. Through nuqs's queue the two go out together.
   */
  it("keeps a mode whose write was still queued when the chip was pressed", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    act(() => queueMode("glossary"));
    await pressChip();
    expect(param("mode")).toBe("glossary");
    expect(param("at")).toBe(block(15));
  });

  /**
   * **It moves the page even when the address already says the origin** — GPT
   * Sol's second finding. `?at=` is section-granular, so a reader who jumped
   * from a section's first block and then wandered inside that section has an
   * address that already names the origin; the restore effect, which moves
   * only on a *change*, would do nothing.
   */
  it("moves the page even when ?at= already names the origin", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(12)), block(25));
    /* The reader has scrolled back into the origin's section, and the spy has
       written its first block — the origin itself. */
    act(() => history.replaceState(history.state, "", `/read/x?at=${block(12)}`));
    const entries = history.length;
    await pressChip();
    expect(moves.list).toEqual([block(12)]);
    expect(param("at")).toBe(block(12));
    expect(history.length, "nuqs must push even when its value is unchanged").toBe(entries + 1);
    expect(readStamp(history.state), "the push must claim and advance the return arm").toBeNull();
    expect(isJumpArmed(), "an unclaimed arm would hide the chip for later entries").toBe(false);
    expect(chip()).toBeNull();
  });

  /**
   * A second jump can replace the return's queued `?at=` before nuqs flushes.
   * The return has already happened on the page, so the new jump starts from
   * that origin and must build on the journey the return left behind — not the
   * pre-return stamp still present on `history.state`.
   */
  it("does not put the undone journey back when another jump wins the queued push", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    jumped(at(block(25)), block(2));
    expect(readStamp(history.state)).toEqual({
      origin: at(block(25)),
      earlier: [at(block(15))],
    });

    const written = new Promise<void>((resolve) => {
      const stop = onAddressChange(() => {
        stop();
        resolve();
      });
    });
    act(() => {
      host.querySelector<HTMLButtonElement>(".return-chip-go")?.click();
      /* No article rows are mounted in this focused harness, so `beginJump`
         measures `top`; that makes the chain assertion especially explicit. */
      beginJump(BLOCKS, block(9), pushAt);
    });
    await act(async () => await written);

    expect(param("at")).toBe(block(9));
    expect(readStamp(history.state)).toEqual({
      origin: TOP,
      earlier: [at(block(15))],
    });
    expect(isJumpArmed()).toBe(false);
  });

  it("keeps that journey when the position spy then retargets the winning jump", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    jumped(at(block(25)), block(2));

    const written = new Promise<void>((resolve) => {
      const stop = onAddressChange(() => {
        stop();
        resolve();
      });
    });
    act(() => {
      host.querySelector<HTMLButtonElement>(".return-chip-go")?.click();
      beginJump(BLOCKS, block(9), pushAt);
      replaceAtNow(block(28));
    });
    await act(async () => await written);

    expect(param("at")).toBe(block(28));
    expect(readStamp(history.state)).toEqual({
      origin: TOP,
      earlier: [at(block(15))],
    });
    expect(isJumpArmed()).toBe(false);
  });

  /**
   * On older Safari nuqs may hold the return for 320ms, while the scroll spy's
   * debounce is 300ms. A reader who moves immediately after returning can
   * therefore replace the queued `at` before the one pushed batch flushes. The
   * final position is the reader's newer one, but the return still owns the
   * journey transition in that batch.
   */
  it("advances the journey when a scroll-spy value wins the return's queued batch", async () => {
    jumped(at(block(15)), block(25));
    jumped(at(block(25)), block(2));

    const written = new Promise<void>((resolve) => {
      const stop = onAddressChange(() => {
        stop();
        resolve();
      });
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>(".return-chip-go")?.click();
      /* This is the state after the spy's 300ms debounce has fired: nuqs's
         global map now carries the later value, while `history: push` from the
         return remains sticky for the batch. */
      replaceAtNow(block(28));
      await written;
    });

    expect(param("at")).toBe(block(28));
    expect(readStamp(history.state)).toEqual({
      origin: at(block(15)),
      earlier: [],
    });
    expect(isJumpArmed()).toBe(false);
  });

  /** Browser Back after a return goes to where the jump had landed. */
  it("leaves Back meaning the jump's destination", async () => {
    history.replaceState(null, "", `/read/x?at=${block(3)}`);
    jumped(at(block(15)), block(25));
    await pressChip();
    await goBack();
    expect(param("at")).toBe(block(25));
    expect(label()).toBe("↩ back to The middle bit");
  });
});

/**
 * **It goes by itself after thirty seconds** — Greg, 2026-10-17 (spya-vzrjju):
 * *"after a while, if I haven't clicked it, probably I'm never gonna … 30
 * second timeout on it, and after that it just disappears"*. It goes the way
 * the × goes, so Back is untouched; it is held while the reader is on it.
 * docs/plans/261018e-a-tap-on-a-cross-reference-shows-its-card-first-and-the-way-back-chip-goes-after-thirty-seconds.md.
 */
describe("the chip times out", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  /** A pointer of this type crossing the chip's edge, as React's enter/leave reads it. */
  const cross = (type: "pointerover" | "pointerout", pointerType = "mouse") =>
    act(() => {
      const event = new MouseEvent(type, { bubbles: true, relatedTarget: document.body });
      Object.defineProperty(event, "pointerType", { value: pointerType });
      chip()?.dispatchEvent(event);
    });
  const going = () => chip()?.classList.contains("return-chip-going") ?? false;

  it("is gone thirty seconds after it appears, the stamp stripped as the × strips it", () => {
    jumped(at(block(15)), block(25));
    const entries = history.length;
    const address = location.pathname + location.search;
    const back = vi.spyOn(history, "back");
    wait(RETURN_CHIP_MS - 1);
    expect(chip()).not.toBeNull();
    expect(going()).toBe(false);
    wait(1);
    /* Fading, and still there to be pressed while it fades. */
    expect(going()).toBe(true);
    wait(1000);
    expect(chip()).toBeNull();
    expect(readStamp(history.state)).toBeNull();
    expect(history.length).toBe(entries);
    expect(location.pathname + location.search).toBe(address);
    expect(back).not.toHaveBeenCalled();
  });

  it("starts the thirty seconds again for a new jump", () => {
    jumped(at(block(15)), block(25));
    wait(RETURN_CHIP_MS - 5000);
    jumped(at(block(25)), block(2));
    wait(10_000);
    expect(label()).toBe("↩ back to How it ends");
    wait(RETURN_CHIP_MS);
    expect(chip()).toBeNull();
  });

  it("does not take a newer way back with it when an older clock runs out", () => {
    jumped(at(block(15)), block(25));
    wait(RETURN_CHIP_MS - 1);
    jumped(at(block(25)), block(2));
    wait(1000);
    expect(label()).toBe("↩ back to How it ends");
    expect(going()).toBe(false);
  });

  it("starts again for a new journey from the same block, and the old clock does not strip it", () => {
    jumped(at(block(15)), block(25));
    wait(RETURN_CHIP_MS - 1);
    jumped(at(block(15)), block(2));
    wait(1000);
    expect(chip()).not.toBeNull();
    expect(going()).toBe(false);
    expect(readStamp(history.state)).not.toBeNull();
    wait(RETURN_CHIP_MS);
    expect(chip()).toBeNull();
  });

  it("a pointer coming onto it while it fades brings it back", () => {
    jumped(at(block(15)), block(25));
    wait(RETURN_CHIP_MS + 100);
    expect(going()).toBe(true);
    cross("pointerover");
    expect(going()).toBe(false);
    wait(RETURN_CHIP_MS * 2);
    expect(chip()).not.toBeNull();
  });

  it("holds while a mouse is on it, and gives a fresh thirty seconds after", () => {
    jumped(at(block(15)), block(25));
    wait(RETURN_CHIP_MS - 1000);
    cross("pointerover");
    wait(RETURN_CHIP_MS * 2);
    expect(chip()).not.toBeNull();
    expect(going()).toBe(false);
    cross("pointerout");
    wait(RETURN_CHIP_MS - 1);
    expect(going()).toBe(false);
    wait(2000);
    expect(chip()).toBeNull();
  });

  it("keeps holding when a new journey appears under the pointer", () => {
    jumped(at(block(15)), block(25));
    cross("pointerover");
    jumped(at(block(25)), block(2));
    wait(RETURN_CHIP_MS * 2);
    expect(label()).toBe("↩ back to How it ends");
    cross("pointerout");
    wait(RETURN_CHIP_MS + 2000);
    expect(chip()).toBeNull();
  });

  it("is not held by a finger, which leaves no pointer resting on it", () => {
    jumped(at(block(15)), block(25));
    cross("pointerover", "touch");
    wait(RETURN_CHIP_MS + 2000);
    expect(chip()).toBeNull();
  });

  it("goes immediately at thirty seconds when reduced motion removes the fade", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    jumped(at(block(15)), block(25));
    wait(RETURN_CHIP_MS);
    expect(chip()).toBeNull();
  });

  it("holds while focus is inside it", () => {
    jumped(at(block(15)), block(25));
    act(() => host.querySelector<HTMLButtonElement>(".return-chip-go")?.focus());
    wait(RETURN_CHIP_MS * 2);
    expect(chip()).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>(".return-chip-go")?.blur());
    wait(RETURN_CHIP_MS + 2000);
    expect(chip()).toBeNull();
  });

  it("does not carry focus from a dismissed chip into a later journey", () => {
    jumped(at(block(15)), block(25));
    act(() => host.querySelector<HTMLButtonElement>(".return-chip-close")?.focus());
    act(() => host.querySelector<HTMLButtonElement>(".return-chip-close")?.click());
    expect(chip()).toBeNull();

    jumped(at(block(2)), block(25));
    wait(RETURN_CHIP_MS + 2000);
    expect(chip()).toBeNull();
  });

  it("cancels both clock callbacks when it unmounts", () => {
    jumped(at(block(15)), block(25));
    const stamp = readStamp(history.state);
    act(() => root.unmount());
    host.remove();
    wait(RETURN_CHIP_MS + 2000);
    expect(readStamp(history.state)).toEqual(stamp);

    /* Leave the shared harness mounted for the outer cleanup. */
    mount();
  });
});

/* ------------------------------------------------------------ Backspace -- */

/**
 * **Backspace presses the chip, while it shows** — a reader asked (spya-yjnpjg)
 * and Greg chose it (spya-dzfvs2, 2026-10-20). Each refusal below is a place
 * where the key belongs to something else: a text box, a picker, a dialog in
 * front, another handler, a held key, an IME.
 * docs/plans/261020u-backspace-takes-the-way-back.md § Greg's answer.
 */
describe("Backspace presses the chip", () => {
  /** A Backspace keydown at `target`, bubbling to window as a real one does. */
  function backspace(target: EventTarget = document.body, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent("keydown", {
      key: "Backspace",
      bubbles: true,
      cancelable: true,
      ...init,
    });
    act(() => void target.dispatchEvent(event));
    return event;
  }
  /** Some markup appended to the page, and the element `select` names focused. */
  function put(html: string, select: string): HTMLElement {
    const wrap = document.createElement("div");
    wrap.innerHTML = html;
    document.body.append(wrap);
    const el = wrap.querySelector<HTMLElement>(select);
    if (!el) throw new Error(`nothing matches ${select}`);
    el.focus();
    return el;
  }

  it("presses it from the page, and claims the key", () => {
    jumped(at(block(15)), block(25));
    const event = backspace();
    expect(presses).toBe(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("presses the return, not the ×, from either of the chip's buttons", () => {
    jumped(at(block(15)), block(25));
    const close = host.querySelector<HTMLButtonElement>(".return-chip-close");
    act(() => close?.focus());
    backspace(close ?? undefined);
    expect(presses).toBe(1);
    expect(readStamp(history.state)).not.toBeNull();
    jumped(at(block(15)), block(25));
    const go = host.querySelector<HTMLButtonElement>(".return-chip-go");
    act(() => go?.focus());
    backspace(go ?? undefined);
    expect(presses).toBe(2);
  });

  it("presses it from Structure's tree, where a press on a section leaves the focus", () => {
    /* The `<ol role="tree" tabindex="0">` is the tree's one focus target; its
       rows take none (StructureListPanel.tsx). */
    jumped(at(block(15)), block(25));
    backspace(put('<ol role="tree" tabindex="0"><li role="treeitem">A</li></ol>', "ol"));
    expect(presses).toBe(1);
  });

  it("presses it from a plain button elsewhere", () => {
    jumped(at(block(15)), block(25));
    backspace(put('<button type="button">x</button>', "button"));
    expect(presses).toBe(1);
  });

  it("does nothing with no chip, and leaves the key to the browser", () => {
    const event = backspace();
    expect(presses).toBe(0);
    expect(event.defaultPrevented).toBe(false);
  });

  it.each([
    ["an input", "<input>", "input"],
    ["a search box", '<input type="search">', "input"],
    ["a textarea", "<textarea></textarea>", "textarea"],
    ["a select", "<select><option>a</option></select>", "select"],
    ["nested contenteditable", '<div contenteditable="true"><p><span tabindex="0">x</span></p></div>', "span"],
  ])("does nothing while typing in %s", (_name, html, select) => {
    jumped(at(block(15)), block(25));
    const event = backspace(put(html, select));
    expect(presses).toBe(0);
    expect(event.defaultPrevented).toBe(false);
  });

  it.each(["listbox", "combobox", "menu", "menubar", "grid", "slider", "spinbutton", "textbox", "searchbox"])(
    "does nothing with focus in a %s, which may use the key itself",
    (role) => {
      jumped(at(block(15)), block(25));
      const event = backspace(put(`<div role="${role}"><span tabindex="0">x</span></div>`, "span"));
      expect(presses).toBe(0);
      expect(event.defaultPrevented).toBe(false);
    },
  );

  it.each([
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
    ["Ctrl", { ctrlKey: true }],
    ["⌘", { metaKey: true }],
    ["auto-repeat", { repeat: true }],
    ["IME composition", { isComposing: true }],
    ["the older IME sentinel", { keyCode: 229 }],
  ])("does nothing with %s", (_name, init) => {
    jumped(at(block(15)), block(25));
    const event = backspace(document.body, init);
    expect(presses).toBe(0);
    expect(event.defaultPrevented).toBe(false);
  });

  it("does nothing once another handler has claimed the key", () => {
    jumped(at(block(15)), block(25));
    const claim = (e: Event) => e.preventDefault();
    document.body.addEventListener("keydown", claim);
    try {
      backspace();
    } finally {
      document.body.removeEventListener("keydown", claim);
    }
    expect(presses).toBe(0);
  });

  it("does nothing while a modeless dialog is open in front — Chat, a comment, the drawer", () => {
    jumped(at(block(15)), block(25));
    backspace(put('<aside role="dialog" aria-label="Chat"><button type="button">x</button></aside>', "button"));
    expect(presses).toBe(0);
    /* And with focus fallen back to the page behind it. */
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    backspace();
    expect(presses).toBe(0);
  });

  it("does nothing over an open native dialog", () => {
    jumped(at(block(15)), block(25));
    put("<dialog open><p tabindex='0'>x</p></dialog>", "p");
    const event = backspace();
    expect(presses).toBe(0);
    expect(event.defaultPrevented).toBe(false);
  });

  it("is not switched off by dialog markup inside the article's own prose", () => {
    /* Both survive the sanitiser, and the prose is a stranger's (GPT Sol,
       261020u build review). */
    jumped(at(block(15)), block(25));
    put('<div class="prose"><div role="dialog">a</div><dialog open>b</dialog><p tabindex="0">c</p></div>', "p");
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    backspace();
    expect(presses).toBe(1);
  });

  it("is advertised on the chip", () => {
    jumped(at(block(15)), block(25));
    const go = host.querySelector(".return-chip-go");
    expect(go?.getAttribute("aria-keyshortcuts")).toBe("Backspace");
    expect(go?.querySelector(".return-chip-key")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("stops listening once the chip has gone", () => {
    jumped(at(block(15)), block(25));
    act(() => dismissJumpOrigin());
    expect(chip()).toBeNull();
    const event = backspace();
    expect(presses).toBe(0);
    expect(event.defaultPrevented).toBe(false);
  });

  describe("on a held or a fading chip", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("still takes the key while it fades", () => {
      jumped(at(block(15)), block(25));
      act(() => void vi.advanceTimersByTime(RETURN_CHIP_MS + 100));
      expect(chip()?.classList.contains("return-chip-going")).toBe(true);
      backspace();
      expect(presses).toBe(1);
    });

    it("still takes the key while focus holds it past thirty seconds", () => {
      jumped(at(block(15)), block(25));
      const go = host.querySelector<HTMLButtonElement>(".return-chip-go");
      act(() => go?.focus());
      act(() => void vi.advanceTimersByTime(RETURN_CHIP_MS * 2));
      backspace(go ?? undefined);
      expect(presses).toBe(1);
    });
  });
});
