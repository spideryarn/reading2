# Granularity zoom

Up: [reading-view-overview.md](reading-view-overview.md)

**What this is now: the tree.** The article cut into nested sections, each with a label and a
summary, which [Structure](structure.md) draws in the band and Marginalia, Diagram and the Spine read
too. Open [§ The tree](#the-tree) and [§ Generation](#generation) before changing the tree's shape
or how it is generated; the stages that build it are in [structure-step.md](structure-step.md), and the view
is in [structure.md](structure.md). The live material later in this doc is in [Structure's two
faces](#structures-two-faces-and-the-width-between-them), [the Spine](#the-spine-a-birds-eye-rail),
[the Arc](#the-arc) and [tree validation](#validate-the-tree-always).

The surrounding tabular-view and Interaction material is history: it describes the gist columns
beside the prose, removed on 2026-09-29. The tree was the first feature, and is still a core one,
but no longer the one everything else is read through.

> **Status, 2026-09-29.** The **tree** is live and is what Structure, Summary, Diagram and the Spine
> draw. The **tabular view** this doc describes — the gist columns beside the prose, the Hierarchy
> mode — was removed that day (Greg: *"Remove the Hierarchy mode altogether. I think the Structure
> mode is better/sufficient."*, SPIDERYARN-READING2-4B); `?mode=hierarchy` opens Structure, and
> `?cols=` / `?text=` are ignored. Sections below about the columns, their fitting and their
> controls are history. [260929d](../plans/260929d-remove-hierarchy-mode-and-heading-numbers.md).
> Summary stopped drawing the tree on 2026-10-01 ([summaries.md](summaries.md)).

## In this doc

Live: the tree, how it is generated, the spine, the arc, validation. History: the rest.

- [§ Intent](#intent) — Greg's original brief, verbatim, and why the framing is a hypothesis
- [§ The shape](#the-shape) — the two-axis picture (up-down chronology, left-right granularity)
- [§ The tree](#the-tree) — the contiguous-range invariant everything rests on
  - [Node shape](#node-shape) — fields of a node; gist vs `navLabel`, and why a leaf has no gist
  - [The supplement node](#the-supplement-node) — footnotes: a node with a title and no gist
  - [Where the tree comes from](#where-the-tree-comes-from) — author headings plus model-proposed seams
- [§ Generation](#generation) — prompt rules, length ceilings, what is cached
- [§ The tabular view](#the-tabular-view) — (history) the gist columns beside the prose, removed 2026-09-29
  - [Structure's two faces](#structures-two-faces-and-the-width-between-them) — live: columns vs nested list and the width between
  - [The spine](#the-spine-a-birds-eye-rail) — live: the proportional rail, hover card, search lanes
  - [The arc](#the-arc) — live: one article-level sentence per part, and how it joins the tree
  - [Too many levels](#too-many-levels-fit-the-columns-dont-just-scroll-them) — (history) fitting columns to the window
  - [Validate the tree](#validate-the-tree-always) — live: `npm run validate-tree` before trusting a new tree
  - [The other view: fisheye](#the-other-view-fisheye) — (history) the sketch that never became a view
- [§ Interaction](#interaction) — (history) anchor invariant and zoom keys
- [§ What would make this fail](#what-would-make-this-fail) — the testable failure modes

## Intent

Greg's description (2026-08-24), verbatim, because the wording carries the design:

> The first thing I'd like to try is a kind of — I think of it as a **recursive summarizer**, but
> maybe that's not the right way to think about it, or almost like a **pre-diagram hierarchical view
> of the article**. So, imagine a book: you could think of the book as being divided into chapters,
> which are divided into sections, which are divided into, I don't know, pages or paragraphs, so on.
> And what I'm wondering is if we used an LLM to **summarize multiple levels of granularity**. […]
> As a user, you can sort of go up and down the levels of granularity. And I'm imagining the
> interface, at least the first version, as being the article **up and down**, and then the scales of
> granularity **left and right**. So maybe the furthest right would be the full article, and the
> furthest left would be — and when I say article, I mean text — the furthest left might be one
> sentence per page or per chapter or something. So by **scrolling rightwards, you get more detail.
> By scrolling downwards, you progress through the chronology of the article.**

Two things to hold onto from that. First, "maybe that's not the right way to think about it" — the
recursive-summarizer framing is a starting hypothesis, not settled; the failure modes at the bottom
of this doc are where it would break. Second, "when I say article, I mean text" — nothing here
assumes journalism, or the web, or a particular length.

## The shape

An article rendered at any of several levels of compression, with two axes:

```
                 LEFT  <------------- zoom ------------->  RIGHT
                 coarse                                    verbatim

  ^        L0            L1              L2                 L3
  |    (whole piece)  (chapters)      (sections)        (paragraphs)
  |
  |    "Consciousness   "Why substrate   "The hard problem   Full text of
  d     is not          matters"          returns"           spya-gp3g6s …
  o     substrate-
  w     independent,    "What the         "Predictive
  n     so AI systems    Turing test      processing gives
  |     that talk        can't see"       us"
  |     like minds
  v     need not be     …                 …                  …
        minds."
```

Vertical is position in the article — the same position, at every zoom level. Horizontal is how
much detail you're getting. Scroll right and the text expands under you; scroll left and it
contracts. You do not lose your place doing it — see [Interaction](#interaction), where the anchor
invariant makes that literal.

## The tree

> We give each paragraph a unique ID. We generate a table of contents that's quite deeply nested —
> all the way down to a paragraph level.

That deeply-nested table of contents and this tree are **the same structure**, not two — see
[architecture.md § Pipeline](architecture.md#pipeline). Structure is it rendered as navigation (the zoom
view, as text, was the removed Hierarchy mode).

The article is a flat sequence of blocks with stable ids (`spya-k3m9qt…`) — see
[block-ids.md](block-ids.md) for the format and
[architecture.md § What a block is](architecture.md#what-a-block-is) for what counts as one. Over
that sequence sits a tree in which **every node covers a contiguous range of blocks**, and **a
node's children exactly partition its range** — no gaps, no overlaps, no reordering.

```
  L0  article ......................................... spya-tgnssb … spya-w8z40d
  L1    chapter "Consciousness & Computation" ......... spya-d3g67c … (idx 34–111)
  L2      section "1: Brains Are Not Computers" ....... spya-sk4su6 … (idx 37–62)
  L3        spya-gp3g6s  spya-rg493b  … (leaves, verbatim)
```

That invariant is the whole trick. Because ranges are contiguous and non-overlapping, any level of
the tree read left-to-right is a valid rendering of the article top-to-bottom, and any block id maps
to exactly one node per level. Zooming becomes a lookup, not a re-layout.

**Order comes from the `blocks.json` index, not from the id.** Block ids are random
([and deliberately so](block-ids.md#why-random-and-not-sequential)), so a range `[firstId, lastId]`
is resolved by looking both endpoints up in the block sequence and comparing *those* positions.
Comparing the id strings themselves — `id > start && id < end` — returns a plausible boolean and is
meaningless. The invariant is unchanged and still load-bearing; only the thing that witnesses it
moved from the id to the index.

**The tree may be ragged.** Nothing requires every branch to reach the same depth: a section the
article divides can have sub-sections, with its paragraphs at depth 4, while its neighbours keep
theirs at depth 3 — as a printed table of contents does. The reading view reads two levels off such
a tree, and they are not the same thing ([261029a](../plans/261029a-structure-one-level-deeper.md)):

- **The section level** (`sectionDepth` in [`position.ts`](../../src/web/position.ts)) is one above
  the leaves and never deeper than 2. `?at=`, Quiz's "where to look again", the return chip, the
  block-link card and the crumbs use it, so a sub-section is inside its section, never a section of
  its own.
- **Structure's frontier** (`structureFrontier`, same file) starts with the section-level node for
  each block and uses the deepest internal node below it where one exists. Structure's "you are
  here" and its ← / → read it. On every tree shape production held before ragged trees, including a
  part with leaves directly under it, it is exactly the section list.

In the geometry, a leaf shallower than the deepest is real only in the leaf column and a
continuation in the columns above it (tree.ts § `buildGeometry`). In the numbering, a paragraph a
section opens with, before its first sub-section, takes no number, so the sub-sections count from
.1 (tree.ts § `buildSummaryTree`; below the parts only, so no number production shows today moved).

### Node shape

```ts
type NodeId = string;      // "n0042"
type BlockId = string;     // "spya-k3m9qt"

interface Node {
  id: NodeId;
  depth: number;           // 0 = whole article
  parent: NodeId | null;
  children: NodeId[];      // [] for leaves
  range: [BlockId, BlockId];  // inclusive, contiguous; resolved via the blocks.json index
  title: string;           // 2–6 words, for Structure and the spine
  gist?: string;           // ONE sentence — what the level above renders. Absent on leaves.
  navLabel?: string;       // leaves only — a Structure paragraph row's text. Never rendered in the reading view.
  summary?: string;        // 2–4 sentences, shown on hover/expand, optional
  sourceHeading?: string;  // the author's own heading, if this node came from one
  treatment?: "supplement";   // the apparatus — see below. Authored title, NO gist.
}
```

(Abridged: [`TreeNode` in `src/types.ts`](../../src/types.ts) is the definition, and has two fields
more — `question`, a Socratic line on the root and the parts that Marginalia shows, and `titleFrom`,
set when a title quotes the block's opening words.)

**Leaves carry no `gist`, but they do carry a `navLabel`.** These are different things, and keeping
them separate is what lets Structure (and, before 2026-09-29, Hierarchy) go "all the way down to a paragraph level" without breaking
[principle 1](product-vision.md#principles).

- A **gist** is *substitutable prose*. It appears in the reading view **in place of** the text it
  compresses. Leaves never get one, because at the rightmost level the real paragraph is right
  there, and a summary must never be shown where the real sentence could be.
- A **navLabel** is *a pointer to prose*. It appears only in Structure's paragraph rows and the spine —
  navigation chrome, never the reading column. Clicking it takes you to the paragraph; it is never displayed
  instead of the paragraph.

Principle 1 asks that "every generated line should be a door, not a wall". A Structure paragraph row is
definitively a door: its whole purpose is to be clicked and left behind. The rule that matters is not "leaves
have no generated text" but **"the reading view never substitutes generated text for prose that
could be shown"** — and that rule is intact.

Two consequences worth stating, because they are easy to get wrong:

- A renderer must never fall back to `navLabel` when `gist` is absent. That fallback silently turns
  navigation chrome into reading content and is exactly the failure principle 1 guards against.
- `navLabel` grows *longer* with depth, where `title` stays short. A chapter has few siblings and
  they are wildly different, so three words distinguish it. A paragraph has twenty siblings all
  about the same subtopic, so three words do not. An entry needs only enough words to tell itself
  apart from its neighbours — and that demand rises as you descend. See
  [structure-step.md](structure-step.md) for the length rules.
- **An absent `navLabel` means *deliberately unlabelled*, and only that** — a caption, a
  pull-quote, a rule. *Not written yet* is a different fact and it does not live on the node: it is
  `Article.navLabelStatus`, one value for the whole revision
  ([structure-step.md § Absence on a node](structure-step.md#absence-on-a-node-is-deliberately-unlabelled-not-written-yet-is-a-column)).
  While that says `pending` or `failed`, every surface below **withholds the whole paragraph-label
  layer** rather than drawing what happens to exist —
  [`src/web/nav-labels.ts`](../../src/web/nav-labels.ts) is the one rule. (The `Paragraphs` pill and
  the leaf column said so in one sentence, because there the reader asked for the layer by name; they
  went with Hierarchy on 2026-09-29.) Structure's nested-list face (Outline mode until 2026-09-10) simply
  does not climb to its paragraph rung, because nobody asked.

  **`pending` is the ordinary state of a newly added article, since 2026-09-06**, and that is worth
  knowing before you read the withheld state as a fault. The label pass left the blocking `structure`
  step — it was 79.5–92% of its wall clock — so pasting a URL gets you the tree and no paragraph
  labels at all, and a free successor job buys them afterwards
  ([structure-step.md § Why they are two steps](structure-step.md#two-steps)). Until it runs the tree carries
  **no** `navLabel` on any leaf, not merely on some, so there is nothing partial for a surface to be
  tempted to draw.

### The supplement node

One node breaks the "every internal node carries a gist" rule, on purpose. Greg, 2026-08-28:

> I feel there should be a way to see it in the structure of the doc (e.g. in the Spine, so that I
> could jump to the Footnotes), but we don't necessarily need to summarise and include it in the
> argument etc. Try and get the best of both worlds.

So the footnotes get **one internal node covering the whole notes range, with an authored title —
"Notes" — and no gist**, and ordinary one-block leaves beneath it:

```
root
  ├── part 1   (gist: generated)
  ├── part 2   (gist: generated)
  └── Notes    ← treatment: "supplement". Authored title, NO generated gist.
        ├── leaf: note block 1
        └── …
```

The field is **`treatment`, not `role`**: on a block, `role` says what kind of content it is, and
reusing the word here would make it mean structural exclusion as well.

**The gist rule is stated in both directions** — an internal node must carry a gist *unless* it is a
supplement, **and** a supplement must not carry one — because keyed on the absence of a gist alone,
a pipeline bug that drops one becomes indistinguishable from a deliberate supplement. Never infer
the role from a missing gist. The exception is paid for with six checks in
[`tree-invariants.ts`](../../src/tree-invariants.ts), each with its own mutation test: a supplement
must be a depth-one child of the root, cover exactly one contiguous range, contain only supplement
blocks, contain every supplement block, have only leaves beneath it, and carry no gist while never
being nested or the root.

**The tree is built from the body alone and the node is appended afterwards**
([`src/supplement.ts`](../../src/supplement.ts)), which is what makes it impossible for a part gist
or the root gist to summarise a footnote: the structure model is never shown one. Everything that
counts parts knows about it — `partsOf` in [`arc.ts`](../../src/arc.ts), the shelf's part and
section counts, the arc's step marker ("3 / 7", never "3 / 9") — and the four things that navigate
by column share one projection, `navigableItems` in [`web/tree.ts`](../../src/web/tree.ts), so that
a reader standing mid-Notes is *in* the "Notes" item in the fisheye, in keyboard navigation, in the
saved reading position and in the arc alike. See [260828o-footnotes.md](../plans/260828o-footnotes.md).

### Where the tree comes from

Most web essays are structurally flat — the Noema test article is ~54 minutes of largely bare
`<p>` with few subheads — so "chapters → sections" usually has to be *proposed*, not read off the
document — and the brief's own "chapters → sections → pages or paragraphs" is a book's structure,
not an essay's. The approach, adopted over the two it was weighed against — the author's headings
alone (faithful and free, but a flat article collapses to two levels) and a model segmenting the
whole piece (uniform depth, but every boundary is the model's opinion):

- Use the author's real headings as hard boundaries where they exist. They are ground truth about
  where the author thought the seams were, and readers recognise them.
- Where a run of blocks is long and unstructured, an LLM proposes boundaries over it by topic shift,
  and titles the resulting nodes.
- Target a roughly even branching factor (~5–9 children per node) so the levels feel like consistent
  strides rather than one level doing all the work.

## Generation

Bottom-up, one pass, precomputed for the whole article and cached.

```
  blocks ──► leaf navLabels ──► section gists ──► chapter gists ──► article gist
             (from block text)  (from children)   (from children)   (from children)
```

(The leftmost step writes leaves' `navLabel`s — Structure's rows for individual paragraphs. Leaves have
no `gist`; the first *gists* appear one level up. See [Node shape](#node-shape).)

**Two things about that diagram are aspiration rather than description, and both matter.** It reads
left to right as a dependency order, and the labels are actually written *last*: the batches are cut
along the finished tree's own section boundaries, because a label's job is to tell its paragraph
apart from its neighbours and the model has to see which neighbours those are
([structure-step.md § Two passes](structure-step.md#two-passes)). And since 2026-09-06 the leaf labels are
**not precomputed at ingest at all** — they are their own pipeline step, off `DEFAULT_INGEST_STEPS`,
bought by a free successor job minutes later, because that pass was 79.5–92% of stage 4's wall clock
([structure-step.md § Why they are two steps](structure-step.md#two-steps)). The gists still arrive with the
tree. What the diagram is right about is the compression relation, which is the paragraph below.

Each parent is written from its children's gists and titles, not from the raw text underneath it.
This is what makes the zoom *feel* coherent: level N genuinely is a compression of level N+1, so
scrolling right always elaborates the thing you were just reading, rather than swapping it for a
differently-organised take on the same material. The cost is a telephone-game drift toward the top
of the tree; mitigate by letting each parent also see its range's headings and first/last block, and
by keeping the tree shallow (3–4 levels covers a book-length piece at branching factor 8).

Prompt rules, derived from the [vision](product-vision.md#principles):

- One sentence for a `gist`, and it must be a *claim or a move*, not a topic label.
  "Seth rejects substrate independence because…" — not "discusses substrate independence".
- Reuse the author's distinctive vocabulary verbatim. Those words are the reader's handholds when
  they descend.
- Never introduce a fact that isn't in the range below.
- No meta-narration ("this section explores…", "the author then turns to…"). **In the prompt only
  since `toc/6`** — this line described a rule the prompt did not contain, which is the sort of thing
  [260903b](../investigations/260903b-facts-that-were-wrong.md) is about.
- **Length runs the opposite way to intuition, and it has to be told to**: the root is the briefest
  line in the tree and the fine rungs are the longest. Left to itself the model does the reverse —
  measured across 1,239 stored gists, the mean ran 28.8 words at the root down to 14.9 at depth 3,
  because "one sentence" applied at every depth means a root sentence grows clauses until a whole
  article fits in it. A fine gist is read *instead of* the paragraphs it covers and can afford a
  subordinate clause; the root is a shelf blurb and cannot. The ceilings live in
  [`src/structure.ts`](../../src/structure.ts) § `GISTS` and
  [`src/structure-expand.ts`](../../src/structure-expand.ts) § `TITLES AND GISTS`, which must agree
  or a tree obeys two budgets.
  [260905f](../plans/260905f-socratic-summaries-eval-admin-page-gating-short-selections.md).
- **The register of a length rule moves the number; its content mostly does not.** Measured over five
  drafts of the same change: a descriptive wording lands on the model's own default, a softened norm
  gives back half, and only a blunt imperative — *"AT LEAST 22 words … the floor is the half that
  will feel wrong, so obey it"* — moves it. It pushes the ceilings too, in both directions, which is
  the price. Worth knowing before rewriting any of these rules "more clearly".

Determinism and cost: the whole tree is generated once per article and cached in the revision's
`tree` column ([`src/db/schema.ts`](../../src/db/schema.ts); `data/<slug>/tree.json` until
2026-09-05 — [storage layout](architecture.md#storage)), keyed on
`hash(extracted blocks) + prompt version + model id`. It is not
lazy — the reader needs the entire leftmost column instantly, since scanning the whole landscape is
the point.

## The tabular view

The first of two planned views, and the one that is built. It is Greg's original framing
(2026-08-24), which he restated after considering the alternative below:

> When I started out, I had this vision basically of a **tabular representation** where up-down is
> chronology in the document and left-right is granularity, with **a column for each level of the
> table of contents**, and that we explicitly create nested table of contents levels just as a normal
> tree hierarchy.

Implemented in [`src/web/TableView.tsx`](../../src/web/TableView.tsx), with the geometry in
[`src/web/tree.ts`](../../src/web/tree.ts).

**It is a literal HTML `<table>`, and that is the point.** One row per block; one column per depth;
an ancestor cell simply spans the rows of its range with `rowSpan`. Because every node covers a
contiguous range and a node's children exactly partition it ([the tree](#the-tree)), that mapping is
exact and needs no layout logic at all — vertical position is *automatically* the same at every level
of granularity, which is the invariant the whole feature rests on. The table isn't a rendering
convenience; it is the tree invariant made visible.

Consequences worth knowing:

- **All levels are on screen at once**, rather than one level at a time. Greg's brief describes
  scrolling left-right *between* granularities; the table shows them side by side instead, so the
  relationship between a gist and the prose under it is visible rather than remembered. The
  granularity buttons in the header toggle columns, which is what "scrolling rightwards" degenerates
  to when every level is already present.
- **Gists stick.** A spanning cell's content is `position: sticky`, so a chapter's gist stays beside
  its text for as long as that text is on screen, then hands over to the next. Without this the
  coarse columns are only readable at the top of each range.
- **Hovering a row lights up its whole ancestor path**, across every column simultaneously — the
  cheapest possible answer to "where am I in the structure".
- **Leaves render `block.html` verbatim**, never a `navLabel`. See the warning in
  [Node shape](#node-shape): falling back to `navLabel` when `gist` is absent would silently turn
  navigation chrome into reading content.

### What the bar calls each column

The controls bar is a row of pills, one per column, coarse to fine — and since 2026-09-05 that is
all it is:

```
  Parts   Sections   Paragraphs
  └─ the columns, coarse to fine ─┘
```

Greg, 2026-09-05: *"The top bars are really crowded and confusing … everything we're showing is
useful and understandable."* So the `Spine` toggle, the `GRANULARITY` label, `Text`, `fit`/`auto`,
the `reading`/`outline` chip, the `↑↓` readout and the tree-version chip all went —
[260905d](../plans/260905d-declutter-the-reading-view-top-bars.md) has what each one was for. The
rail is simply on now, and the prose is simply there; `?spine=0` still works and nothing on screen
writes it. **`?text=0` no longer survives arrival**: it was the one state the reader could not get
out of once the pill that wrote it had gone, so `?mode=hierarchy&text=0` is rewritten to
`?mode=structure` (`?mode=outline` until 2026-09-10) before anything is drawn and the pair is dropped whatever the mode
([url-state.md](url-state.md)).

**And so did `Arg`**, on the same day and by the same instruction:

> For Hierarchy mode, let's get rid of the "Arg" button and functionality altogether.
>
> — Greg, 2026-09-05

That is the L0 column, and it is the *column* that went — see [the arc](#the-arc), which is still
generated and still on screen elsewhere.

**And the pills took the full words on the same day**, `Parts` / `Sections` / `Paragraphs` where they
read `L1` / `L2` / `Para`. The numbers had been defended on the grounds that *"`Parts` and
`Sections` is exactly what those depths mean here, and both the column header and the tooltip say
so"* — and stage 3 took the header row's height away, while a touch reader cannot open a tooltip. So
both legs of the argument went at once and it inverted. The full words cost roughly 90px of a row
that shed well over 300.

- **`Paragraphs`** is the leaf column, one line per paragraph beside the prose
  ([the paragraph outline](#both-at-once-the-paragraph-outline-beside-the-prose)), and it only
  appears in reading mode. Named for what is in it rather than for its depth, which is the same
  objection Greg raised against `L0` and `L3` on 2026-08-27: a leaf sits at depth 3 on one article
  and depth 5 on another, so the number was the one label that read differently per article.

There is now **one** name per column: `columnLabel` in [`tree.ts`](../../src/web/tree.ts), worn by
the pill and by the `<th scope="col">` a screen reader hears. `columnHint` is the tooltip, built
*from* `columnLabel` so a column renamed once is renamed in both. `columnPill` — the short second
name — went on 2026-09-05; `tests/column-names.test.ts` exists because three different strings for
one column meant a rename could land in two of them and look correct.

#### The header row kept its element and gave up its height <a id="the-header-row"></a>

Greg, 2026-09-05: *"I'm even wondering if we can get rid of the row of column-header-labels in
Hierarchy mode … to save on vertical space."* It went — as a row. **The `<thead>` is still there**,
one `<th>` per column, `height: 0`, no padding, no border, its label in an `.sr-only` span
(`--head-h` in [styles/tokens.css](../../src/web/styles/tokens.css) § tokens). Deleting it was the first draft of
this change and GPT Sol refused the plan over it, correctly: three things read that row and none of
them reads a pixel of it.

| What the `<thead>` is for | After |
|---|---|
| The visible column names | gone; the pills in the bar wear them |
| Column geometry for the fisheye panels — [column-context.md](column-context.md) reads `thead th[data-col]` for every panel's `left`, `width` and `bottom` | unchanged, and *better*: `bottom` is now the bar's own edge, so a panel starts directly under the bar |
| `<th scope="col">` naming cells for a screen reader | unchanged; the pills are buttons outside the table and can never do this |

Delete it and Hierarchy's Parts and Sections columns become **empty boxes** — the gist cell under a
panel deliberately draws only its boundary, so the panel is the only thing rendering the words.

### Two modes: reading and outline

Greg, 2026-08-24:

> There should be one level higher. In other words, I want to be able to easily see the whole table
> of contents.

Those are two different requests and both are satisfied, but not by the same change.

**One level higher** was answered literally at first: depth 0 got its own column, because without
it the coarsest thing on screen was the parts list and there was no single place saying what the
piece *is*. Both halves of that have since moved. What the column *rendered* changed once — the root
node turned out to be a constant, so it carried [the arc](#the-arc) instead, and "what the piece is"
moved to the masthead — and then on 2026-09-05 the column itself went
([above](#what-the-bar-calls-each-column)). **Depth 0 is not an offerable column any more**, from
`?cols=` or anywhere else: `offerableGists` in [`layout.ts`](../../src/web/layout.ts) is the one
place that says so, and an old `?cols=0,1,2` drops the `0` and opens the other two.

**Seeing the whole table of contents** is not about adding a column, and this is the part worth
understanding. In reading mode the ToC rows are all present — but a part's row and the next part's
row are separated by thousands of pixels of prose, so "the outline" is something you scroll through
rather than something you see. Adding L0 does not fix that; nothing in the horizontal axis can.

The fix is in the *vertical* axis, and it was already latent in the table: **hide the text column and
every row collapses to its natural height**, turning the same table into a compact whole-article
outline. Same tree, same rowSpans, same alignment — only the tallest column is gone.

That mode needs one thing reading mode does not: a column for the **leaf `navLabel`s**, which
otherwise have nowhere to render. It appears in outline mode only, and is not user-togglable,
because a navLabel beside the very paragraph it labels is noise, and — per
[Node shape](#node-shape) — must never stand in for prose that could be shown. Hiding the prose
deliberately, to navigate, is the one context where navigation chrome is the point.

`?text=0` used to open straight into this, so a whole-article ToC was a shareable link rather than a
button you had to find. **It does not any more** — the `Text` pill went on 2026-09-05 and left the
address with no way out, so it is rewritten to `?mode=structure` on arrival (`?mode=outline` until
2026-09-10) ([url-state.md](url-state.md)). Structure mode is where a whole-article overview lives
now — its nested-list face was Outline mode until then — and it has its own shareable address. `#<blockid>` still opens at a paragraph.

### Structure's two faces, and the width between them

Structure draws the same tree two ways: **two linked columns** (`StructurePanel`, every part on the
left and the sections of the one you are in on the right) where the band is wide enough for them,
and **the nested list** (`StructureListPanel`, which was Outline mode) where it is not
([260910g](../plans/260910g-structure-mode-subsumes-outline.md)). Greg, 2026-09-28:

> The 1-column mode is fine. But the 2-column mode is a little hard to read because the text is
> small the columns are really narrow. Perhaps we only switch to 2-column mode when the window is a
> little wider, and provide more space for the 2 columns, etc. And also make the visuals a bit more
> consistent (e.g. colours, highlighting) etc across 1- and 2-column modes.

Three things follow from that, and each has one home:

- **The columns get a band of their own width.** Every other mode's band is 288–400px, and until
  that day so was Structure's, which is why its columns were never wider than 181px. Now each column
  is at least as wide as the list face's content box at its narrowest (17rem), and the band jumps to
  hold them — **609px, a 1165px window** — or stays the ordinary band with the list in it.
  `structureColumnsBand` in [`layout.ts`](../../src/web/layout.ts) is the one statement of it;
  [narrow-windows.md](narrow-windows.md) has the arithmetic and what it means on an iPad.
- **One type scale for both faces**: `--structure-tier-*`, declared once in
  [`structure-list.css`](../../src/web/styles/structure-list.css). The list steps through all four with
  distance; the columns use `near` for rows and `mid` for paragraphs and gists.
- **One "you are here"**: the `--highlight-wash` ground at weight 650, and a 2px `--highlight` thumb
  on the rail — the list's `.now` and the columns' `aria-current` rows look the same. Rails and
  brackets are `--rule-strong` in both; the hover is `--surface-raised` in both.

The list of what differed and what each became is in
[260928a § One look](../plans/260928a-structure-two-columns-readable.md#3-one-look-across-the-two-faces).

### Both at once: the paragraph outline beside the prose

> I really like the Outline 1-sentence-paragraphs. But I also always want to be able to see the full
> text. Can you look for a way to show both the Outline *and* the Full-text-reading at the same time.
>
> — Greg, 2026-08-25

The leaf column — one `navLabel` per paragraph — is no longer confined to outline mode. Turned on
with the **`Paragraphs`** pill, it sits between the gists and the prose, so reading mode now contains
everything outline mode had *plus* the article, each label on the same row as the paragraph it
labels. Opt-in, never chosen by auto-fit, because it costs a column's width and most reading doesn't
want it.

**Where there are no labels to draw the pill is replaced by the reason**, not disabled with the
reason in a tooltip — a touch reader cannot open one, which is the same argument that named these
pills `Paragraphs` rather than `L3`. So a reader cannot open the column while it is empty; what is
left is a reader who already had it open, or a `?cols=` naming the leaf depth by hand, and for them
the column carries the sentence **once**, in one cell spanning the article, instead of a blank cell
per paragraph. Where the column is not on screen at all nothing is said, because there is nothing
to say. [`src/web/nav-labels.ts`](../../src/web/nav-labels.ts).

> [!WARNING]
> The first version of that cell was drawn whenever the labels were missing, without checking that
> the leaf column was one of the table's columns — and it is not, by default. `<colgroup>` allocates
> one `<col>` per column plus one for the prose, so the extra `<td>` took the **prose** column's
> width and the article went invisible, off the right edge of the window, with nothing thrown and
> nothing logged. Found in a browser on 2026-09-06; the guard and its test are in
> the table's `withheldLeafCell` guard and `tests/paragraph-labels-withheld.test.tsx` — both gone
> with the columns on 2026-09-29.

**This does not breach the navLabel contract** ([node shape](#node-shape)), and the distinction is
worth being precise about. The rule is that a navLabel must never be shown *instead of* prose that
could be displayed — because a pointer to prose is not a substitute for it. Here the prose is right
beside it. That is annotation, not substitution.

**What it does not solve, stated plainly.** The outline is only compact *because* the text is absent.
Turn the text on and every row grows to prose height, so consecutive labels are separated by
hundreds of pixels: you get the outline *alongside* the text, but you can no longer scan the whole
article's paragraph outline at a glance the way outline mode lets you. Those two things are mutually
exclusive in a single table with shared rows, and no amount of styling changes that — it follows
directly from the invariant that makes the view work at all.

Two ways out, neither built, in rough order of preference:

1. **Elastic rows.** One table still, but rows outside the section you are reading collapse to their
   navLabel while the current section expands to full prose. Keeps the alignment invariant exactly;
   turns the trade from all-or-nothing into a gradient. Closest in spirit to
   [the fisheye sketch](#the-other-view-fisheye), and the two should probably be designed together.
2. **Two synchronised panes**, outline scrolling at its own rate beside the prose. Gives a genuine
   whole-article outline, but abandons shared rows — the one guarantee the tabular view is built on —
   and has to replace it with scroll synchronisation, which is a weaker promise.

### The spine: a bird's-eye rail

> I want the left-hand most column to show a bird's eye view. So perhaps the first and maybe second
> levels of the table of contents in a fairly information dense way. I guess deciding whether it
> should be first or first and second might depend on how many first level there are. Maybe they're
> collapsible, I'm not sure, but I need a way to see where I am in the whole article.
>
> — Greg, 2026-08-25

The last clause is the one that decides the design. **An overview has to be visible all at once**,
and a table column cannot be: consecutive entries are hundreds or thousands of pixels apart, so a
column only ever shows you the entry you are standing in. So the spine is not a column. It is a
separate `position: fixed` rail, filling the available height between the top controls and bottom
dock, in
[`src/web/Spine.tsx`](../../src/web/Spine.tsx).

It is **proportional, not a list**. Each L1 gets vertical space in proportion to how much of the
document it actually occupies, so the rail is a squashed picture of the article rather than an index
of it — and the you-are-here band is then a real position indicator rather than a decoration. Greg
chose this over an equal-weight outline knowing the cost, which is that a short part gets a sliver
too thin to hold its own label.

Four decisions worth keeping:

- **Segments are sized from measured pixel heights, not word counts.** In outline mode every row
  collapses to one line, so a 900-word part and a 100-word part become nearly the same height on
  screen; a word-count rail would point confidently at the wrong place. `Spine.tsx` measures the
  real row geometry and re-measures on resize, on mode change, and on `document.fonts.ready`.
  Measuring means the rail is correct in both modes for free.
- **L2 is ticks and hit targets, never labels in the band.** Labels in the band cannot work, and the
  reason is the tree invariant itself: children exactly partition their parent, so the first child's
  label always begins at exactly the same pixel as its parent's, and the two collide. Instead L2
  draws as a hairline (so the article's subdivision stays visible even where there is no room for a
  word of it) with a transparent full-height button over it, because a 1px tick is not something
  anyone can click.
- **The detail the sliver can't hold lives in a hover tooltip.** Every hit target carries one, and it
  is the payoff of the proportional design rather than an apology for it: where the section sits
  in the article's outline (its part, its neighbours, its place in the part), its gist, the
  sub-sections inside it, its length, and how far into the piece it sits — on a band that may be two
  pixels tall and carry no label at all. The outline is the "where am I" card Skim uses, bounded to
  three rows a level because this card cannot scroll —
  [261003d](../plans/261003d-spine-hover-card-shows-where-the-section-sits-in-the-article.md). The tooltips are *grouped*, so
  once one is open the neighbours open with no second wait and running the pointer down the rail
  reads the article's sections one after another. Built on Floating UI — why that library, and what
  it is doing for us: [tooltips.md](tooltips.md).

  **Every card in a window taller than 600px ends in a key** (since 2026-10-20, Greg's `spya-ah5ws6`: *"also explain to the user
  what the Spine means/how it works/what all the colours etc connote"*): one sentence on what the
  spine is, then a swatch and two words for **each kind of mark the rail is drawing now, and only
  those** — so it grows a *search matches* chip, in each lane's colour, when a search is on. The full
  legend is nine kinds of mark on a card that cannot scroll; the reader's question is about the one
  in front of them. Hidden from screen readers (the card is every band's description) and in windows
  600px tall or shorter. [`spine-key.tsx`](../../src/web/spine-key.tsx);
  [261020e](../plans/261020e-spine-card-explains-the-spine-and-keys-its-colours.md).
- **What is on screen is said by lightness, not by more orange** (since 2026-10-22, Greg's
  `spya-wzssyu`: *"Make it a bit clearer in the spine which bits are visible on the screen."*). The
  rail off screen is veiled toward the panel, and the stretch on screen keeps its full strength
  between the two orange edges. The veil sits under the marks a reader asked for (search, quotes,
  where you jumped from), so they keep their colour wherever they are.
  [261022c](../plans/261022c-spine-shows-clearly-what-is-on-screen.md).
- **There is one rail, and it is the collapsed one** — 12px of bands, ticks and marks, at every
  window width. Halved from 24px on 2026-08-28, and the names it can no longer hold were already in
  the hover card — [260828ay-spine-rail.md](../plans/260828ay-spine-rail.md).
   Greg, 2026-08-26: *"There are two versions of the Spine — a collapsed and an
  expanded view. Let's get rid of the expanded view, so it's always collapsed."*

  What went with it: a 13rem form that carried the part titles inside the bands, and a header strip
  at the top of the rail naming the current L1 and L2. Names now live in the hover card only, which
  is where a proportional rail was always going to have to put most of them — most bands are too
  thin for a label even at 13rem, so the wide rail was buying words for the few longest parts at the
  cost of 184px taken from the reading column on every screen wide enough to trigger it.

  It also deletes the fiddliest arithmetic in [`layout.ts`](../../src/web/layout.ts). Deciding
  *when* the labels were affordable was a real problem: a plain width threshold made the fit
  **non-monotonic** — at 1099px you got three gist columns and at 1100px one, because the rail's own
  growth ate 184px, so dragging the window wider removed two levels of context and handed back a
  rail nobody had asked for. The fix was to show labels only at widths where they cost no column
  (~1280px for a three-level tree). With one width there is nothing left to decide. (The
  non-monotonicity was found by `spideryarn2-cd`, 2026-08-25, by sweeping widths — at any single
  width the old behaviour looked like a considered trade. The sweep was a test in
  `tests/layout.test.ts` — no width ever showed fewer columns than a narrower one — and went with
  the columns on 2026-09-29; `tests/layout.test.ts` still sweeps the band's invariants "at every
  width, root and rail".)
- **It is on unless the URL says otherwise**, in every mode, outline included — Greg, 2026-09-05:
  *"we don't need the 'Spine' button (let's just default to always showing it)"*. Decided in
  [`layout.ts`](../../src/web/layout.ts) § `fitView`, not in the rail itself, so that one function
  answers every "how wide is anything" question.

  It used to be off by default in outline mode, on the argument that the table there *is* a
  whole-article overview and a rail beside it is a second copy of the same thing. That argument is
  still true and no longer wins: the `Spine` pill that could have put the rail back went with the
  rest of the controls bar, and a rail nobody can ask for cannot default to absent.
- **`?spine=0` is the only thing that takes it away**, and the parameter keeps **three** states
  rather than two ([url-state.md](url-state.md)): absent means *nobody has touched this*, which is
  what entering Search or Ideas restores for a reader who had hidden the rail. Nothing in the UI
  writes it any more.

  One consequence worth knowing before you touch it: the rail's width is taken out of the prose
  column's, so hiding it **rewraps every paragraph in the article**. Every row changes height, which
  is why `fit.spine` is part of `layoutKey` in
  [`reader/Reader.tsx`](../../src/web/reader/Reader.tsx) — the rail's own
  measurements and the `?at=` tracker's both have to be redone.

- **Search results paint into it**, added 2026-08-26 at Greg's request — one lane per switched-on
  saved search down the right-hand edge, each bar as tall as the paragraph it names and in that
  search's colour. This is the payoff of the rail being *proportional*: it is the only place a
  search's **shape** exists, and a shape is what a list of thirty passages cannot show. The rail's
  own pixel geometry is what places them, never the character ruler a result row prints its "42% in"
  from — the two disagree, and by enough to put a mark in the wrong band. Full account, including
  why the lanes are packed rather than fixed and why the words matcher gets a lane too, in
  [search.md § The rail, and the shape of a search](search.md#the-rail-and-the-shape-of-a-search).
  Entering search mode clears `?spine=`, so a reader who had put the rail away gets it back rather
  than half a feature drawn where they cannot see it.

Because the spine now carries the coarse levels, **auto-fit stopped opening the L0 column at all** —
not "first to go on a narrow window", but never a candidate in the first place, on any window (below)
— and what the article *is* lives in the masthead, so that cost nothing.
[SPIDERYARN-READING2-Z], 2026-09-04: Greg on an iPad had reached `?cols=1,2` by hand and asked
whether that shouldn't be the default. **On 2026-09-05 the column went entirely**, `?cols=0` and all
([above](#what-the-bar-calls-each-column)).

### The arc

**Where it is today, first.** The arc is generated exactly as this section describes, and it is
rendered as **rung 4 of Structure's nested-list face** — the sentence for the part you are in
([`StructureListPanel.tsx`](../../src/web/StructureListPanel.tsx)), which was Outline mode until 2026-09-10
([260910g](../plans/260910g-structure-mode-subsumes-outline.md)). It is no longer a column in Hierarchy: Greg,
2026-09-05, *"let's get rid of the 'Arg' button and functionality altogether"*, and
[260905d](../plans/260905d-declutter-the-reading-view-top-bars.md) § Decisions 5 took the column and
left the artefact, because Outline was already reading it and
[260903b](../plans/260903b-one-structure-mode-hierarchy-and-outline-merged.md) decision 7 makes it
Argument mode v1. Nothing below about *what an arc sentence is and why* has changed; read it as the
description of a live artefact whose column has moved.

> I can't currently see any value to the L0 column. It just has a single entry. Can you? Can we do
> more with it? If not, should we remove it?
>
> — Greg, 2026-08-25

He was right, and the reason is structural rather than a matter of taste. **Depth 0 is the tree's
root, and a tree has one root**, so `buildGeometry` emitted exactly one cell spanning all 139 rows,
for every article, forever. A column in this view means *this level's value at your position*; a
column with one cell is a constant, carrying zero information per pixel travelled — and it was not
even new information, because the same sentence was in the masthead an inch above it.

It was not free, either — at the time this was written, L0 appeared automatically whenever three gist
columns fit, from ~1100px up, so on any laptop at full screen. Across 1100–1440px it squeezed L1 and
L2 down to 176–229px *and* held the prose at its 544px floor. Turning the constant sentence into the
arc bought back some of that cost without giving up the column; auto-fit no longer opening L0 bought
back the rest; and deleting the column on 2026-09-05 finished the thought.

So the question became: is there anything that is genuinely **article-level** and still **varies
vertically**? One thing, and it is not a level of the tree:

- An **L1 gist** says what this part says, in the part's own terms. Delete the rest of the article
  and it still reads correctly.
- An **arc sentence** says where the whole argument stands by the time you reach this part: what has
  been established, what is still owed, or the turn between the two. It is a claim about the article,
  made from a position inside it. Delete the rest of the article and it stops making sense — which is
  the test, and the reason it cannot collapse into being a second gist.

```
  arc                                   part gist (L1)
  "Brains are not Turing machines;      "Leaving Turing world drags the
   what is left is to say where          material substrate back into any
   else there is to stand."              account of experience."
```

**No narrating the article.** The first draft of the prompt got sentences like *"The piece opens by
asking whether…"* and *"…the argument then turns to…"*: a whole clause spent announcing that a
summary is coming, in the narrowest column on screen. So the prompt now forbids making the article
the subject — no "the piece", "the article", "the argument", "the author" — and asks for the state of
the argument said directly. Relational is still required; it just has to be carried by the claim
("Brains are not Turing machines; what is left is…") rather than by a stage direction.

**Its cells are the parts' cells.** The arc is built from the L1 column's own geometry
([`tree.ts` § the arc](../../src/web/tree.ts)), so the two share boundaries by construction rather
than by two walks of the tree happening to agree — which is what lets Structure's list face (Outline mode until 2026-09-10) hang the sentence
off the part row it belongs to. It used to be its own rung on the ← / → ladder, borrowing the parts'
row starts inside `navPlan`; with the column gone, ← stops at Parts
([keyboard.md](keyboard.md#choosing-the-level-without-a-mouse)).

Three decisions worth keeping, the first two of them written for the column and kept for whatever
draws the arc next:

- **It reads as a different kind of thing, not a second opinion.** Same boundaries as L1 means the
  risk is looking like a duplicate, so it carried no title — a step marker (`3 / 9`) instead — and
  set its sentence smaller and lighter. The distinction has to be visible before it is read.
- **A missing sentence draws nothing.** Never the part's gist, which would quietly turn the arc back
  into a copy of its neighbour. In the column this had teeth beyond taste: a skipped `<td>` does not
  leave a gap in an HTML table, it shifts every later cell in the row one column left, so every part
  got a cell whether or not the arc had words for it. `buildArcColumn` still emits them that way.
- **It is a separate artefact, joined by range.** `arc.json`, not a field on `tree.json`, because
  the tree is stage 4's and `npm run structure` rewrites it wholesale — anything merged in would vanish
  without a trace on the next run. Entries are matched to parts by block range and never by node id:
  ids are positional, a re-run renumbers them, and matching by index would hand every sentence to
  its neighbour while still looking perfectly plausible. An entry that no longer matches is dropped.

Generation is [`src/arc.ts`](../../src/arc.ts) — stage 5b, one model pass over the tree skeleton plus
the full text (asked once more if the answer cannot be used and there is time left), run with `POST /api/jobs { slug, steps: ["arc"], force: ["arc"] }`. Both inputs on
purpose: you cannot write "what remains" without seeing what comes after, and the full text is what
keeps the sentences in the author's vocabulary rather than in a summary of a summary. Without
`arc.json` nothing draws the rung, so the feature is additive and an article is readable without it.

**Still open.** Whether this earns its place is being judged by using it, and the honest risk is the
one the [vision](product-vision.md) warns about: an arc sentence is generated prose about the argument rather
than a door into it. The defence is that it says *where you are in a case being made*, which is
orientation rather than substitution — but that is an argument, not evidence.

### Too many levels: fit the columns, don't just scroll them

> If we had more than two or three levels, I think it will quickly get too narrow if we try and fit
> everything on the screen at once. So maybe we have some minimum width for each column and allow for
> scrolling, and if we do that, perhaps we always keep the leftmost and perhaps the rightmost visible,
> and so the scrolling's just the middle. I don't know, maybe that'd be confusing, but let's try it.
>
> — Greg, 2026-08-24

Built as described, then found wanting and revised. Minimum widths plus horizontal scrolling *works*,
but on any laptop it means a column permanently buried under the pinned prose: three gist columns and
the reading column come to 70rem — 1120px — so a 1000px window is 120px short before you have done
anything. Scrolling to a column you can never see all of is not really an answer.

So the view now **chooses which columns to show, and how wide**, in
[`src/web/reader/Reader.tsx` § fitting](../../src/web/reader/Reader.tsx):

- **Shrink first, drop second.** Gist columns squeeze from a comfortable 15rem down to 11rem before a
  level is given up. At 1035px two columns at 15rem don't fit, but the same two squeezed to ~14.9rem
  do — two levels of context beat one.
- **L0 is not a column at all, and after that the coarser of what's left wins.** The spine already
  shows what L0 would (above), so fit's starting set is L1 and L2 — and since 2026-09-05 that is
  true of an explicit `?cols=` too, which is `offerableGists` in
  [`layout.ts`](../../src/web/layout.ts). It was merely never *auto*-opened before then —
  [SPIDERYARN-READING2-Z](../plans/260904b-address-user-feedback-reports-batch.md). Squeezed further
  than that, L2 goes before L1: the finest gist is the one that earns its place next to the paragraph
  it summarises, but a reader down to one column is choosing between "the part I'm in" and "the
  paragraph I'm in", and the part is what orients them.
- **The reading column takes the slack**, so the table fills the window exactly when it can and
  overflows by a known amount when it can't. At 1600px: L1/L2 at 240px and 1108px of prose. At
  760px: one gist column — L1 — at 204px and 544px of prose, fitting exactly. At 700px there is no
  gist column left and the prose column *is* the window.

  **Auto-fit never overflows**, and this line said it overflowed by 44px at 700px until 2026-08-28.
  That stopped being true on 2026-08-27, when `gistsThatFit` was allowed to return zero rather than
  stopping at one — before that a 390px phone got a 720px table with every line of prose cut
  mid-word. Overflow is now reachable only by asking for it: a manual `?cols=` is honoured exactly,
  including one that does not fit ([layout.ts](../../src/web/layout.ts)).
- **Touching a granularity button takes the columns off automatic** and leaves them where you put
  them; an `auto` control puts them back. The window should not quietly overrule a choice you made.

Three things that make this work rather than merely function:

- **The page scrolls horizontally, not an inner container.** Wrapping the table in `overflow-x: auto`
  would force `overflow-y` to `auto` as well, which would silently break every vertical sticky in the
  view — the gists that ride alongside their range, and the two header bars. Instead the document
  itself is wide, the bars are `sticky` on *both* axes, and cell pinning is plain `position: sticky`
  on `<td>`. That in turn requires `border-collapse: separate`, because sticky cells are unreliable
  under `collapse`.
- **Widths are explicit, and the table is `table-layout: fixed`.** This reverses the obvious choice
  and it is worth knowing why. Automatic table layout sizes a column by its content, and the content
  here is prose; combined with the `max-content` wrapper that horizontal sticky scrolling needs, it
  laid every gist out on one unwrapped line and produced a **4231px table inside a 1600px window**.
  Choosing the widths ourselves makes the geometry predictable and makes the fit calculation and the
  rendering agree by construction instead of by two lists of numbers being kept in sync.
- **Only the left end pins, and the asymmetry is the point.** Greg's brief said "always keep the
  leftmost and perhaps the rightmost visible" — and the hedge in *perhaps* turns out to be
  load-bearing. Pinning left is free when you haven't scrolled: the column's static position already
  *is* the left edge, so it sits exactly where it would anyway and only starts covering its
  neighbours once you deliberately scroll away from them. Pinning right is not free. A sticky element
  is painted with **no space reserved for it**, so `right: 0` shifts the last column left by the
  entire horizontal overflow the moment the page loads — covering that many pixels of live content at
  rest, before the reader has touched anything. At 700px with three gist columns open that was the
  whole Sections column, 396px of it, hidden under the prose on arrival with nothing to indicate it
  was there. Reserving the space properly means lifting the column out of the table's scroll extent
  (the frozen-pane pattern: two tables kept in sync), which is a large restructure to buy back a
  behaviour that only matters while overflowing — and auto-fit makes overflowing rare. So the prose
  no longer pins; you scroll right to reach it, and the coarse column stays put on the left.
  (Mechanism diagnosed by the `narrow-layout-probe` agent, 2026-08-25.)
- **The left pin sticks at the spine's edge, not at zero.** The rail is `position: fixed`, so it does
  not push the sticky edge along for us; `left: 0` would slide the pinned column underneath it.
- **Overflow has to be discoverable.** macOS hides its scrollbars until you move, so a table that runs
  off the right edge looks identical to one that simply ends there. A fade at the trailing edge says
  "this continues" without claiming a row of chrome, and is drawn only while something is actually out
  there — which the view knows exactly, because it chose the width.

**Below 760px the left column stops pinning horizontally.** The two pinned layers are anchored to opposite
edges, so they overlap once `gist + prose > viewport`; both used to carry the same `z-index`, which
meant the winner was decided by document order rather than by anyone. Now the prose wins explicitly,
and below the collision width the left column simply scrolls with everything else — a gist column you
can scroll away from is better than one permanently underneath the prose. (Threshold identified by
`spideryarn2-c1`, 2026-08-25.)

The way to do that is `left: auto`, **not** `position: static`. Going static also cancels the
element's *vertical* stickiness, and one of the elements involved is a column header — so the first
attempt silently stopped the table head pinning under the controls bar, on exactly the narrow screens
where losing it hurts most. It looked fine in a screenshot at the top of the page and only showed up
in a `getBoundingClientRect()` reading taken 4000px down. A sticky element with `left: auto` has no
horizontal anchor and keeps its `top` one, which is precisely what was wanted.

### Validate the tree, always

The client does not crash on a malformed tree — it silently draws a **wrong article**, because
`rowSpan` arithmetic over bad ranges still produces a plausible-looking table. So the invariants are
checked explicitly by [`src/validate-tree.ts`](../../src/validate-tree.ts):

```
npm run validate-tree -- example
npm run validate-tree -- data/<slug>
```

Anything writing a `tree.json` should run it. It checks contiguity, exact partitioning,
depth/parent agreement, that every block is covered by exactly one leaf, and that leaves carry no
`gist`. It resolves ranges through the `blocks.json` index, never by comparing id strings
([why](block-ids.md#the-cost-we-accepted)).

### The other view: fisheye

Not built as a view. Its first descendant is [column-context.md](column-context.md): four
toggleable treatments of the gist columns, one of them the "current cell centred, neighbours
smaller" idea in Greg's own words, built as experiments to compare rather than as a second interface. It came out of a conversation on 2026-08-24 about what "efficient but deep" reading
actually needs — the observation being that a single global granularity cannot express the thing
readers most want, which is to be **deep in one place and shallow everywhere else**. Greg:

> You made this suggestion about a fisheye view and I really like the idea of that, but that does
> complicate things and it's a different interface. … So we're going to have a React web server or
> whatever that has two interfaces, two views. One is my tabular version and one is the fisheye
> version. And I'd say do whichever one is simpler first.

The sketch, recorded so it isn't lost:

- A slider sets a **baseline** depth; proximity to the reader's position adds depth on top of it, so
  detail follows attention and the periphery stays compressed with no explicit gesture. This is
  Furnas's degree-of-interest, applied to prose: show content when
  `rank ≤ baseline − distance-from-focus`, where distance is measured in the tree, not in pixels.
- Focus is a **fixed reading line** roughly 40% down the viewport — text flows past a stationary
  line. This is the detail that makes it work: tying focus to the mouse pointer creates a reflow
  feedback loop, where expanding under the pointer displaces the line the pointer was on, which
  expands the next one, and the page churns. Scroll anchors to the focused node's top edge so it
  unfolds *downward* rather than sliding out from under you.
- It wants a per-sentence rank rather than a per-node depth, since granularity varies *within* one
  screen. Whether that rank is derived from tree position (each node promoting its best sentence,
  which guarantees even coverage and gives literally "one sentence per chapter" at the far left) or
  from a global salience score (honest about which passages are dense, but it clumps and leaves whole
  sections blank) was **never decided**, because the view was never built. The recommendation at the
  time was the first, the hierarchical budget: it delivers the brief's own description of the
  leftmost column and degrades gracefully. A global score with a per-section floor would read better
  than either and is two interacting mechanisms to tune.

Note this view leans toward showing the author's real sentences rather than generated gists, which
is a different bargain from the tabular view's and closer to
[principle 1](product-vision.md#principles). That tension is worth resolving deliberately rather than by
whichever view gets built second.

## Interaction

**Position is a block id, not a scroll offset.** The client tracks the block id nearest the top of
the viewport (the *anchor*). On a zoom change: find the node at the new depth whose range contains
the anchor, render that level, and scroll so that node sits where the anchor was. The reader's eye
stays put while the text breathes around it.

- ~~**Zoom out (←)** — each visible group of items collapses into its parent's gist.~~
  ~~**Zoom in (→)** — each visible gist is replaced by its children's gists.~~ **Superseded.** That
  was written for a view showing one level at a time; the tabular view shows every level at once, so
  there is no single "current level" for a key to move. Choosing levels is the `L1 / L2` buttons
  ([what the bar calls each column](#what-the-bar-calls-each-column)) and `?cols=`
  ([url-state.md](url-state.md#the-parameters)). The keys went instead to **stepping
  through the article one item at a time, at whichever level the pointer is hovering** — and ended up
  on ↑ / ↓ rather than ← / →, because up-down is the axis that means "further through the piece" at
  every level of this view. ← / → then came back to granularity after all: they move that *aim*
  sideways across the columns, so the level can be chosen without a mouse. See
  [keyboard.md](keyboard.md#choosing-the-level-without-a-mouse).
- **Discrete levels, animated between.** v1 snaps to integer depths; continuous zoom was left as a
  later question, and went with the columns.
- **Click a gist to descend into just that node**, leaving the rest of the article coarse. This is
  the focus+context mode and it's likely how the feature is actually used — you scan L1, spot the
  one chapter you care about, and drop into it alone. v1 should support it even if uniform-level
  zoom is the default.
- **Persistent spine.** A thin left rail always shows the L1 titles with the current position
  marked, so the reader never loses the whole-article context regardless of zoom.
- **Reading-progress is preserved across zoom** — blocks the reader has actually passed through at
  the verbatim level are marked, and that marking is visible at coarse levels too (a chapter shows
  as read / part-read / unread). The unit of "read" is the block id, so it survives everything.

## What would make this fail

Worth stating up front, because each is a testable failure mode:

- **The gists are good enough.** If the coarse levels are satisfying to read, we've built exactly
  the thing [product-vision.md](product-vision.md) says not to build. Watch for readers who never scroll right.
  Mitigation is in the prompting: gists that assert something specific enough to make you want the
  argument, and that read as pointers rather than as prose.
- **Boundaries feel arbitrary.** LLM-proposed sections that cut mid-argument make the coarse levels
  incoherent and the reader distrusts the whole structure. Test on flat articles specifically.
- **Losing your place.** If zoom transitions jump the reader, the axis metaphor collapses. The
  anchor invariant above is load-bearing; treat a broken anchor as a P0 bug.
- **Uniform-level zoom is the wrong default.** Possible that nobody wants the whole article at L2,
  and everybody wants focus+context. Build both, watch which gets used.
