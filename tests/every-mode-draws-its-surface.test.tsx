// @vitest-environment jsdom
/**
 * **Every mode, as its owner gets it: what the press spends, and what the band
 * draws.**
 *
 * `BAND_SAYS` in tests/public-network-trace.test.tsx is total over `Mode` and
 * already makes a fifteenth mode a red compile — but it checks what a
 * **visitor** sees, and six of the fourteen end at one shared sentence there.
 * Nothing rendered an **owner's** real controller and asked what it drew. So a
 * fifteenth mode could be wired end to end with a band that renders nothing at
 * all, and every test in the suite would stay green.
 * docs/plans/260906d-make-style-ownership-visible-and-a-new-mode-fail-to-compile.md
 * § Stage 4.
 *
 * ## One file, one harness, two phases — and the two phases are not a
 * duplication
 *
 * The first instinct was one sweep over one fixture state, on the grounds that
 * two sweeps would be two harnesses agreeing with each other. That is a
 * contradiction rather than a simplification, and GPT Sol showed why:
 *
 *  - to prove a Dock press **posts a job**, the artefact has to be **missing** —
 *    a mode with its artefact already there spends nothing, correctly;
 *  - but a controller with a missing artefact draws its *empty* or *running*
 *    state, not its populated body. Any `says` asserted from there would be
 *    matching chrome, and deleting the real Ideas, Quotes, Timeline or Reception
 *    renderer would leave the sweep green.
 *
 * So: one `<App/>`/`NuqsAdapter`/`StrictMode` harness — the one
 * tests/a-broken-mode-leaves-the-article-readable.test.tsx establishes — and two
 * phases with **different fixtures**. Phase A serves 404 for every artefact and
 * checks `SPENDS`. Phase B serves a populated, deliberately asymmetric one for
 * each and checks `DRAWS`.
 *
 * ## Phase A runs twice: once per door into a mode
 *
 * Since 2026-09-07 there are two ways to open a mode — the bar button, and the
 * command bar's Enter — and Greg's rule is that the second costs exactly what
 * the first costs. So phase A is parameterised over `TRIGGERS` and the same
 * four assertions run through each. **That had to be here rather than in a unit
 * test**: GPT Sol's F4 on 260906h is that comparing `pendingActivation` proves
 * nothing, because a token is not a post and Diagram's Force, Drift and Trail
 * spend through mount-time POSTs that leave no token at all. See `Trigger`.
 *
 * ## Neither table is derived from the code it is about
 *
 * `SPENDS` is written from the product rule — *pressing a mode with nothing in
 * it generates it* — and never from `MODE_TARGET` in src/web/activation.ts.
 * Deriving it would make this file agree with whatever the implementation does,
 * which is the whole failure mode it exists to prevent. Same rule as
 * `BAND_SAYS`' own literals, and for the same reason.
 *
 * ## `DRAWS` is not nullable, and that is the point of it
 *
 * A `{ where: string | null; says: string | null }` permits exactly the omission
 * this file exists to catch: `{ where: ".mode-band.research", says: null }`
 * passes over an empty band shell, and `{ where: null, says: null }` passes over
 * a controller nobody wrote. So both fields are required and non-empty.
 *
 * A mode that genuinely draws no band says so in the same table, as a
 * `kind: "none"` row that must carry **the control**: what is on screen
 * instead. There was a `NO_BAND_MODES` list here until GPT Sol's F21, and it
 * excused a mode from the table and skipped it at run time from one reading —
 * so a mode added to it was checked by nothing. `DRAWS` is total over `Mode`
 * now, and there is no way to be absent from it.
 *
 * And `says` is a **body literal unique to this file's fixture** — a term
 * invented here, a sentence written here — never a heading, a status line, a
 * button label or an empty-state sentence. A string the empty state could draw
 * is a string that proves nothing.
 *
 * ## Read only what a reader can read
 *
 * `readable()` below strips `[hidden]`, `[aria-hidden="true"]` and screen-reader
 * copies before matching, and every match is scoped to the exact band.
 * `BAND_SAYS`' docblock records why: `StructureListPanel` draws five `aria-hidden`
 * copies of its rows to measure them, so deleting the visible list left the
 * expected text on the page and the sweep green.
 */
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { enableHistorySync, NuqsAdapter } from "nuqs/adapters/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODE_CATALOG } from "../src/mode-catalog.js";
import { MODES, type Mode } from "../src/modes.js";
import type { AutoRunTarget } from "../src/web/auto-run-targets.js";
import { commandId, modeCommand } from "../src/web/command-match.js";
import { MODE_LABEL } from "../src/title-text.js";
import { modeDoor } from "./helpers/dock-more.js";
import type {
  Article,
  BlockId,
  ChatThread,
  Bibliography,
  Reception,
  Explanations,
  Faq,
  SourcesClaimList,
  ReceptionCounts,
  ReceptionLosses,
  Glossary,
  Ideas,
  Quotes,
  SearchRun,
  SimpleSummary,
  Timeline,
  Skim,
  ArticleThread,
} from "../src/types.js";
import type { SavedCriterion } from "../src/saved-criteria.js";

/* ------------------------------------------------------------- the reader --

   One owner, all the way through: this file is about the surface *nobody else
   renders*, so there is no visitor arm anywhere in it. */

const OWNER = { id: "owner-1", email: "owner@example.com" };

vi.mock("../src/web/useSession.js", () => ({
  useSession: () => ({ session: null, user: OWNER, loading: false, known: true }),
}));

const authListeners: ((event: string, session: unknown) => void)[] = [];

vi.mock("../src/web/lib/supabase.js", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
      refreshSession: async () => ({ data: { session: { access_token: "t" } } }),
      onAuthStateChange: (fn: (event: string, session: unknown) => void) => {
        authListeners.push(fn);
        return { data: { subscription: { unsubscribe() {} } } };
      },
      signOut: async () => ({ error: null }),
    },
  },
  googleSignInAvailable: false,
}));

/* The browser APIs the reading view uses that jsdom does not have. */
class NoResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
Object.assign(globalThis, { ResizeObserver: NoResizeObserver });
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  }),
});
Object.defineProperty(window, "scrollTo", { writable: true, value: () => {} });
if (!(globalThis as { CSS?: unknown }).CSS) {
  (globalThis as { CSS?: unknown }).CSS = { escape: (s: string) => s };
}

/* ------------------------------------------------------------- the article --

   Three blocks and a two-node tree, the same shape the other `<App/>` harnesses
   use. The child node is what gives Structure's list any structure to draw at all. */

const SLUG = "a-piece";
const PARAGRAPH =
  "The instrument was built before anybody could say what it would measure, and the theory followed it.";
const LINK_PHRASE = "the theory followed it";
const SECOND = "A later chapter revisits the same episode from the other side again.";

/**
 * **The child node's gist.** Deliberately different from every string in
 * `DRAWS`, so no band's assertion can be satisfied by it. (It was what
 * Hierarchy's gist columns had to show, until that mode retired on 2026-09-29.)
 */
const COLUMN_GIST = "Where the argument finally lands.";
/**
 * The root's gist. Summary's band drew it until its outline went on 2026-10-01
 * (plan 261001p); nothing asserts it now, and it stays so the tree is a real
 * one, different from every string in `DRAWS`.
 */
const ROOT_GIST = "The piece says the instruments came first.";
/** The child node's title — the one row Structure's list can draw on this fixture. */
const OUTLINE_ROW = "The instrument came first";

const BLOCKS: Article["blocks"] = [
  {
    id: "spya-aaaaaa",
    tag: "h1",
    kind: "heading",
    level: 1,
    text: "A piece",
    words: 2,
    html: "<h1>A piece</h1>",
    gistable: false,
  },
  {
    id: "spya-bbbbbb",
    tag: "p",
    kind: "text",
    text: PARAGRAPH,
    words: 17,
    html:
      '<p>The instrument was built before anybody could say what it would measure, and <a href="https://outside.example/linked-evidence">the theory followed it</a>.</p>',
    gistable: true,
  },
  {
    id: "spya-cccccc",
    tag: "p",
    kind: "text",
    text: SECOND,
    words: 11,
    html: `<p>${SECOND}</p>`,
    gistable: true,
  },
];

const TREE: Article["tree"] = {
  version: "test",
  generator: "test",
  slug: SLUG,
  rootId: "n0",
  nodes: {
    n0: {
      id: "n0",
      depth: 0,
      parent: null,
      children: ["n1"],
      range: ["spya-aaaaaa", "spya-cccccc"],
      title: "A piece",
      gist: ROOT_GIST,
    },
    n1: {
      id: "n1",
      depth: 1,
      parent: "n0",
      children: [],
      range: ["spya-bbbbbb", "spya-cccccc"],
      title: OUTLINE_ROW,
      gist: COLUMN_GIST,
    },
  },
};

const OWNED: Article = {
  highPowerSince: null,
  titleOverridden: false,
  blocks: BLOCKS,
  tree: TREE,
  assets: undefined,
  /* Stage 5's labels are done, so the tree renders with its headings rather
     than the run of blank leaf cells a `pending` article would draw. Nothing
     here asserts on it; it is `ready` so that no mode's surface is missing for
     a reason this file is not about. */
  navLabelStatus: "ready",
  sourceGuess: undefined,
  meta: { slug: SLUG, title: "A piece", url: "https://example.com/a" },
};

/* ------------------------------------------------------- the populated set --

   One invented string per mode, and no two the same. A band drawing another
   band's content, or drawing shared chrome, cannot satisfy its own row. */

const GLOSSARY_TERM = "Kolmogorov depth";
const IDEA_NAME = "Instruments outrun explanation";
/**
 * **The line the panel actually draws.** Quotes are verbatim, so this one is
 * necessarily a span of the paragraph above — which is why the match is scoped
 * to the band and not to the page.
 */
const QUOTE_LINE = "before anybody could say what it would measure";
const TIMELINE_LABEL = "The Vienna calibration";
const RECEPTION_APPLIES = "A replication in Leiden reached the opposite reading.";
/* The page title a Reception row leads with since 260929h — the applies paragraph
   above now sits closed behind the row's `more`, so it is not what a reader sees. */
const RECEPTION_TITLE = "The Leiden replication";
/* A work's title, which is what a row leads with — drawn from the artefact,
   so a panel that drew its controls and no rows would not satisfy it. */
const CITATION_TITLE = "Elements of Episodic Memory";
/** Sources › Not cited's one stored row (plan 261011ac): a paper OpenAlex found that the Bibliography does not list. */
const RELATED_TITLE = "Instruments Before Theories";
/* Investigate's first suggested question, written out rather than imported, so a
   valid `?sources=investigate` that drew Reception (or nothing of Investigate's) is red
   (GPT Sol's F7 on plan 261020n). */
const INVESTIGATE_SUGGESTED = "How has this piece been received, and by whom?";
/* Where it sits' literature-search button, written out for the same reason (plan 261025h). */
const SITUATE_RUN = "Search the literature";
/* The sources digest's own button, with none stored (SourcesDigestPanel.tsx § `DIGEST_RUN`). */
const DIGEST_RUN = "Write the digest";
const RELATED_WORK = {
  kind: "found",
  works: [{ openalexId: "W1234567", title: RELATED_TITLE, authors: ["Ada Lovelace"], authorCount: 1, year: 2019 }],
  excluded: 0,
  bibliographyStale: false,
  bibliographyCapped: false,
  yearLimited: 2021,
  queryChanged: false,
  searchedAt: "2026-10-11T09:00:00.000Z",
};
/* A question — the row's own content, not the (i) card's promise, which is a
   constant a panel with no rows would still be free to draw. */
const FAQ_QUESTION = "Why trust a rig nobody could yet explain?";
/* An explanation's own words — the row's content, not the (i) card's promise
   or the labels, which are constants. */
const EXPLANATION_TEXT = "The rig was trusted before anyone could say why it worked.";
/* The current stop's role — drawn on the current row only, so a panel that
   drew the stepper and no rows would not satisfy it. */
const SKIM_ROLE = "Where the chapter turns";
/* A post's own words — the numbered list's content, not the counts line or
   *Copy the thread*, which a thread of any posts would draw alike. */
const THREAD_POST = "The rig came first; the theory of what it measured came later.";
const SKETCH_NODE = "The calibrated rig";
const SEARCH_CRITERION = "wherever the piece leans on an unnamed source";
const CRITERION_TEXT = "every claim that rests on a single study";
const CHAT_TITLE = "Why the instrument comes first";
const CHAT_ANSWER = "Because the measurement is doing the arguing.";
const LEARN_TITLE = "What I took from the middle section";
const LEARN_ANSWER = "You held on to the calibration and lost the caveat.";

const GLOSSARY: Glossary = {
  version: "test",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  entries: [
    {
      id: "spya-term23",
      name: GLOSSARY_TERM,
      kind: "concept",
      aliases: [],
      senseHere: "How much work it took to build the thing.",
      blocks: ["spya-bbbbbb"],
    },
  ],
  passes: 1,
  generatedAt: "2026-09-01T09:00:00.000Z",
  elapsedMs: 1,
};

const IDEAS: Ideas = {
  version: "test",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  ideas: [
    {
      id: "spya-kdea34",
      name: IDEA_NAME,
      provenance: "assumed",
      statement: "You cannot theorise about what you have no way to measure.",
      occurrences: [
        { blockId: "spya-bbbbbb", quote: "The instrument was built", reasoning: "It rests on it." },
      ],
    },
  ],
  generatedAt: "2026-09-01T09:00:00.000Z",
  elapsedMs: 1,
};

const QUOTES: Quotes = {
  version: "test",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  quotes: [
    {
      id: "spya-qte234",
      blockId: "spya-bbbbbb",
      text: QUOTE_LINE,
      start: PARAGRAPH.indexOf(QUOTE_LINE),
      reason: "It is the sentence the whole chapter turns on.",
      importance: 90,
      striking: 80,
    },
  ],
  discarded: {
    unfound: 0,
    otherVoice: 0,
    wrongLength: 0,
    overlapping: 0,
    overCap: 0,
    malformed: 0,
  },
  generatedAt: "2026-09-01T09:00:00.000Z",
  elapsedMs: 1,
};

const TIMELINE: Timeline = {
  version: "test",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  events: [
    {
      id: "spya-evt234",
      label: TIMELINE_LABEL,
      dating: { kind: "words", phrase: "before the theory" },
      order: 1,
      modality: "happened",
      occurrences: [{ blockId: "spya-bbbbbb", quote: "The instrument was built", start: 0 }],
    },
  ],
  orderConflicts: 0,
  generatedAt: "2026-09-01T09:00:00.000Z",
  elapsedMs: 1,
};

const BIBLIOGRAPHY: Bibliography = {
  version: "test",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  citations: [
    {
      id: "spya-c7t2wd",
      key: "work:elements of episodic memory|tulving|1983",
      title: CITATION_TITLE,
      authors: "Tulving",
      year: "1983",
      why: "The idea the piece tests.",
      relevance: 0.9,
      influence: 0.9,
      mentions: [{ blockId: "spya-bbbbbb", quote: "The instrument was built", start: 0 }],
      citedAt: ["spya-bbbbbb"],
      firstCited: "spya-bbbbbb",
      citedInBody: true,
      url: "https://scholar.google.com/scholar?q=Elements",
      linkFrom: "search",
    },
  ],
  capped: false,
  generatedAt: "2026-09-01T09:00:00.000Z",
  elapsedMs: 1,
};

/**
 * **A plain-words paragraph** — what Summary's band draws since its outline
 * went (plan 261001p). The default level's first paragraph; the others are
 * different strings, so the row proves the band opened on `brief`.
 */
const BRIEF_PARA = "A short one about the rig.";

const SIMPLE: SimpleSummary = {
  version: "simple/2",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  generatedAt: "2026-09-01T09:00:00.000Z",
  elapsedMs: 1,
  profileHash: null,
  levels: {
    brief: [
      { text: BRIEF_PARA, ids: ["spya-bbbbbb" as BlockId] },
      { text: "And why it matters.", ids: ["spya-cccccc" as BlockId] },
    ],
    fuller: [
      { text: "The fuller one names the rig.", ids: ["spya-bbbbbb" as BlockId] },
      { text: "Then says what it measured.", ids: ["spya-bbbbbb" as BlockId] },
      { text: "Then why the order matters.", ids: ["spya-cccccc" as BlockId] },
    ],
  },
};

const THREAD: ArticleThread = {
  version: "tweets/5",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  limit: 280,
  posts: [{ text: THREAD_POST, chars: [...THREAD_POST].length, blocks: ["spya-bbbbbb" as BlockId] }],
  generatedAt: "2026-09-01T09:00:00.000Z",
  elapsedMs: 1,
};

const FAQ: Faq = {
  version: "test",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  questions: [
    {
      id: "faq-q1",
      question: FAQ_QUESTION,
      passages: [{ blockId: "spya-bbbbbb", quote: "The instrument was built", start: 0 }],
    },
  ],
  dropped: {
    unknownIds: 0,
    unquoted: 0,
    tooLong: 0,
    duplicate: 0,
    unanchored: 0,
    overCap: 0,
    malformed: 0,
  },
  generatedAt: "2026-09-01T09:00:00.000Z",
  elapsedMs: 1,
};

const EXPLANATIONS: Explanations = {
  version: "test",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  profileHash: null,
  explanations: [
    {
      id: "expl-1",
      blockId: "spya-bbbbbb" as BlockId,
      quote: "The instrument was built",
      text: EXPLANATION_TEXT,
      sure: false,
      outside: false,
    },
  ],
  dropped: { malformed: 0, unknownIds: 0, unquoted: 0, tooLong: 0, ambiguous: 0, badText: 0, repeated: 0, overCap: 0 },
  generatedAt: "2026-09-01T09:00:00.000Z",
  elapsedMs: 1,
};

/* One stop, on the one quote above — a route is quote ids and nothing else. */
const SKIM: Skim = {
  version: "test",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  profileHash: null,
  stops: [{ quoteId: "spya-qte234", depth: 1, role: SKIM_ROLE }],
  visible: [1, 1, 1],
  offered: 1,
  dropped: { unknownQuote: 0, duplicate: 0, sameBlock: 0, malformed: 0, badRole: 0, overCap: 0, collapsed: 0 },
  generatedAt: "2026-09-01T09:00:00.000Z",
  elapsedMs: 1,
};

const NO_LOSSES: ReceptionLosses = {
  uncited: 0,
  selfSource: 0,
  unverifiedSource: 0,
  directnessUnverified: 0,
  sourceIsCopy: 0,
  claimNotInBlock: 0,
  unknownBlockId: 0,
  malformed: 0,
};
const COUNTS: ReceptionCounts = {
  returnedSources: 1,
  reportedRows: 1,
  keptRows: 1,
  omittedOverCap: 0,
  lost: NO_LOSSES,
  webSearches: 1,
};

/** A listed claim's own line, the model's words under the article's (plan 261008i § 2). */
const CLAIM_STATEMENT = "The instrument came before any account of what it measured";
const CLAIM_LIST: SourcesClaimList = {
  version: "debate-claims/1",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  claims: [
    {
      id: "spya-clm234",
      blockId: "spya-bbbbbb" as BlockId,
      quote: "instrument was built before anybody could say what it would measure",
      statement: CLAIM_STATEMENT,
    },
  ],
  dropped: { unknownIds: 0, unquoted: 0, tooLong: 0, duplicate: 0, overCap: 0, malformed: 0 },
  generatedAt: "2026-10-08T10:00:00.000Z",
  elapsedMs: 1,
};

const RECEPTION: Reception = {
  version: "test",
  generator: "test",
  slug: SLUG,
  sourceHash: "hash",
  searchedAt: "2026-09-01T09:00:00.000Z",
  direct: {
    rows: [
      {
        id: "spya-dbt234",
        url: "https://example.org/leiden",
        title: RECEPTION_TITLE,
        sourceQuote: "We could not reproduce the calibration.",
        relation: "disputes",
        lean: "leans-against",
        applies: RECEPTION_APPLIES,
        articleReferenceQuote: "The instrument was built",
        /* The witness is the same string as `articleReferenceQuote` — that is
           how src/reception.ts builds a `named` signal, and a fixture that split
           them would describe a row the pipeline cannot produce.

           **The `quoted` signal beside it is what keeps this row on screen.** The
           identification bar landed on 2026-09-06 and this fixture on the same
           day, on separate branches; the signal was added on 2026-09-07, when
           the merge first put the two in one tree and the band came out empty.
           The bar defaults to `quoted` — measured on the corpus, because a page that
           merely shares a title may be about a same-named successor — so a
           `named`-only row is hidden by design, and this fixture drew a band with
           nothing in it but chrome: exactly the F6 failure this sweep was
           calibrated against, reached by a real change rather than by a mutation.

           The quote is a genuine run of `PARAGRAPH`, and its block is
           `spya-bbbbbb` rather than the `h1`, because quotation evidence is taken
           from prose only (GPT Sol's F1): a title of eight words was otherwise
           evidence for itself. The two ratios are what `shingleOverlap` returns
           for one window of a short article. */
        identifies: [
          {
            kind: "quoted",
            quote: "instrument was built before anybody could say what it would measure",
            blockId: "spya-bbbbbb",
            coverage: 0.5,
            density: 0.2,
          },
          { kind: "named", by: "title", witness: "The instrument was built" },
        ],
      },
    ],
    counts: COUNTS,
  },
  claims: { rows: [], counts: { ...COUNTS, returnedSources: 0, reportedRows: 0, keptRows: 0 } },
  elapsedMs: 1,
};

const SKETCH = {
  title: "One instrument, one claim",
  caption: "The measurement is doing the arguing.",
  scenes: [
    {
      id: "s0",
      title: "Overview",
      height: 200,
      items: [
        {
          kind: "node",
          id: "n1",
          shape: "box",
          x: 10,
          y: 10,
          w: 140,
          h: 40,
          text: SKETCH_NODE,
          size: "md",
          block: "spya-bbbbbb",
        },
      ],
    },
  ],
};

const SEARCHES: SearchRun[] = [
  {
    id: "spya-run234",
    criterion: SEARCH_CRITERION,
    kind: "meaning",
    createdAt: "2026-09-02T09:00:00.000Z",
    status: "done",
    hits: [
      {
        blockId: "spya-bbbbbb",
        quote: "The instrument was built",
        confidence: 90,
        reasoning: "It says the thing.",
      },
    ],
  },
];

const CRITERIA: SavedCriterion[] = [
  {
    id: "spya-crt234",
    criterion: CRITERION_TEXT,
    config: { kind: "single" },
    createdAt: "2026-09-02T09:00:00.000Z",
    status: "done",
    results: [],
  },
];

type Seeded = ChatThread & { turns: number };

const CHAT_THREAD: Seeded = {
  id: "spya-thr234",
  title: CHAT_TITLE,
  createdAt: "2026-09-04T10:00:00.000Z",
  updatedAt: "2026-09-04T10:01:00.000Z",
  kind: "chat",
  anchor: { blockId: "spya-bbbbbb" },
  turns: 1,
  messages: [
    {
      id: "spya-msg234",
      role: "user",
      text: "Why is the instrument carrying the argument?",
      createdAt: "2026-09-04T10:00:00.000Z",
      status: "done",
    },
    {
      id: "spya-msg235",
      role: "assistant",
      text: CHAT_ANSWER,
      createdAt: "2026-09-04T10:01:00.000Z",
      status: "done",
    },
  ],
};

const LEARN_THREAD: Seeded = {
  id: "spya-thr235",
  title: LEARN_TITLE,
  createdAt: "2026-09-04T11:00:00.000Z",
  updatedAt: "2026-09-04T11:01:00.000Z",
  kind: "learn",
  turns: 1,
  messages: [
    {
      id: "spya-msg236",
      role: "user",
      text: "I remember the calibration came first.",
      createdAt: "2026-09-04T11:00:00.000Z",
      status: "done",
    },
    {
      id: "spya-msg237",
      role: "assistant",
      text: LEARN_ANSWER,
      createdAt: "2026-09-04T11:01:00.000Z",
      status: "done",
    },
  ],
};

/* --------------------------------------------------------------- the server --

   Two states, chosen per phase. `missing` answers 404 for every artefact — the
   state in which a press costs money. `populated` answers all of them, which is
   the only state in which a band's *body* is on screen at all. */

type Fixtures = "missing" | "populated";
let fixtures: Fixtures;
/**
 * **Whether the populated artefacts were written for a profile** — off
 * everywhere but the corner-badge sweep below, which turns it on to make the
 * owner's profile icon draw (every hook reads `profileHash != null`).
 * Plan 261002e.
 */
let profiled = false;
/** The fixture as served: its own `profileHash`, or one, when `profiled`. */
function stamped<T extends object>(artefact: T): T {
  return profiled ? { ...artefact, profileHash: "test-profile" } : artefact;
}
/**
 * **The Sketch, served even in the `missing` state.** Set only by the
 * Illustrated press: the plates are painted from the Sketch, so with no Sketch
 * drawn there is nothing for that press to arm and `useAutoRun` retires it
 * unspent (src/web/useIllustrated.ts § the automatic run waits for the Sketch).
 * Arming Illustrated is therefore only observable on an article that already
 * has one.
 */
let sketchDrawn = false;

/** Every `POST /api/jobs` body, in order. */
const posts: { slug: string; steps: string[] }[] = [];

/**
 * **Every request that is not a `GET`, in order** — `METHOD /path`, verbatim.
 *
 * The recorder watched `POST /api/jobs` and threw the rest away, and that was
 * the hole: the job queue is not the only way this app spends money. GPT Sol,
 * F11, 2026-09-06 — adding `?diagram=force` to Diagram's row below stayed green
 * while the press bought an embedding through `POST /api/similar`, because
 * nothing was looking. So the recorder now takes **the class**: a mutation is
 * anything that is not a `GET`, and every scenario has to account for all of
 * them. A new paid endpoint a mode press can reach is a red test on the day it
 * is wired, whether or not anybody thought to name it here.
 */
const mutations: string[] = [];

/**
 * **The mutations a press may make that buy nothing**, each with the reason,
 * because an allowlist without one grows by accident.
 *
 * Deliberately short. Anything not on it must be named by the press that causes
 * it — `Press.spends` below.
 */
const FREE_MUTATIONS: readonly { what: RegExp; why: string }[] = [
  {
    what: /^POST \/api\/library\/[^/]+\/open$/,
    why: "the shelf's own bookkeeping — which article was last opened. No model call.",
  },
];

/**
 * **What this scenario bought outside the job queue**, sorted and **counted**.
 *
 * A list rather than a set. It was a set until GPT Sol's F22, on the grounds
 * that `<StrictMode>` invokes every effect twice — but that erased the
 * difference between a press that buys one request and a press that buys the
 * same one twice, and the second is money a reader really pays. The harness
 * artefact is dealt with where it is caused, in `open()`'s `strict` flag;
 * see its note for the measurement. `POST /api/jobs` is left out because it is
 * asserted in full, with its steps, through `posts`.
 */
function paidPosts(): string[] {
  return [...mutations]
    .filter((m) => m !== "POST /api/jobs")
    .filter((m) => !FREE_MUTATIONS.some((free) => free.what.test(m)))
    .sort();
}

/**
 * **Every `AutoRunTarget`, written out here rather than derived.**
 *
 * A `Record<AutoRunTarget, true>` so a twelfth target is a compile error in
 * this file — the same reason `SPENDS` is total over `Mode`. Not derived from
 * `MODE_TARGET`, which is the table this file exists to check.
 */
const EVERY_TARGET: Record<AutoRunTarget, true> = {
  glossary: true,
  ideas: true,
  quotes: true,
  timeline: true,
  reception: true,
  /* Claims's Claims list — armed one level down, by a press that lands on Claims. */
  "sources-claims": true,
  /* Where it sits: the works cited and the search of the literature, behind one press (plan 261026g). */
  "sources-where": true,
  /* The press that turns the margin on: the same search, from the margin (plan 261029h). */
  "margin-literature": true,
  /* Sources › Digest: its own step, armed by a press on its chip (plan 261030b). */
  "sources-digest": true,
  bibliography: true,
  faq: true,
  explanations: true,
  relations: true,
  skim: true,
  sketch: true,
  illustrated: true,
  thread: true,
  quiz: true,
  /* Summary's Simple chip — armed one level down, never by the mode button. */
  simple: true,
  promises: true,
  candidates: true,
};
const TARGETS = Object.keys(EVERY_TARGET) as AutoRunTarget[];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const GONE = () => new Response(null, { status: 404 });

function artefact(url: string): Response | null {
  const has = fixtures === "populated";
  if (url.startsWith("/api/glossary/"))
    return has ? json({ glossary: stamped(GLOSSARY), stale: false, outdated: false, profileChanged: false }) : GONE();
  if (url.startsWith("/api/ideas/"))
    return has ? json({ ideas: stamped(IDEAS), stale: false, outdated: false, profileChanged: false }) : GONE();
  if (url.startsWith("/api/quotes/"))
    return has ? json({ quotes: stamped(QUOTES), stale: false, outdated: false, profileChanged: false }) : GONE();
  if (url.startsWith("/api/timeline/"))
    return has ? json({ timeline: TIMELINE, stale: false, outdated: false }) : GONE();
  if (url.startsWith("/api/reception/"))
    return has ? json({ reception: RECEPTION, stale: false, outdated: false }) : GONE();
  if (url.startsWith("/api/bibliography/"))
    return has ? json({ bibliography: BIBLIOGRAPHY, stale: false, outdated: false }) : GONE();
  /* Sources' Not cited: the stored search, or none. Its GET never searches. */
  if (url.startsWith("/api/related-work/")) return json(has ? RELATED_WORK : { kind: "not-searched" });
  /* Nobody has searched the literature: the none-yet answer (Where it sits, plan 261025h). */
  if (url.startsWith("/api/situate/")) return json(null);
  /* Nobody has written the sources digest: the none-yet answer (plan 261030b). */
  if (url.startsWith("/api/sources-digest/")) return json(null);
  /* Sources' Claims: the reader's checks (none), and the list. Before
     2026-10-09 nothing here opened Claims, so neither was served. */
  if (url.startsWith("/api/sources-claims/") && url.endsWith("/checks")) return json({ checks: [] });
  if (url.startsWith("/api/sources-claims/"))
    return has ? json({ claimList: CLAIM_LIST, stale: false, outdated: false }) : GONE();
  if (url.startsWith("/api/faq/"))
    return has ? json({ faq: FAQ, stale: false, outdated: false }) : GONE();
  if (url.startsWith("/api/explanations/"))
    return has
      ? json({ explanations: stamped(EXPLANATIONS), stale: false, outdated: false, profileChanged: false })
      : GONE();
  /* Marginalia's relation words. */
  if (url.startsWith("/api/relations/"))
    return has
      ? json({
          relations: { relations: { "spya-cccccc": "but" } },
          stale: false,
          outdated: false,
        })
      : GONE();
  if (url.startsWith("/api/thread/"))
    return has ? json({ thread: stamped(THREAD), stale: false, profileChanged: false }) : GONE();
  if (url.startsWith("/api/skim/"))
    return has
      ? json({ skim: SKIM, stale: false, outdated: false, profileChanged: false, notOnRoute: 0 })
      : GONE();
  if (url.startsWith("/api/sketch/"))
    return has || sketchDrawn
      ? json({ sketch: SKETCH, stale: false, outdated: false, profileChanged: false })
      : GONE();
  if (url.startsWith("/api/illustrated/")) return GONE();
  if (url.startsWith("/api/simple/"))
    return has ? json({ simpleSummary: stamped(SIMPLE), stale: false, outdated: false, profileChanged: false }) : GONE();
  return null;
}

function reply(url: string, method: string, body: string | null): Response {
  /* First, before any route decides anything: a mutation this function forgot
     to record is a mutation the sweep cannot see. See `mutations`. */
  if (method !== "GET") mutations.push(`${method} ${url}`);
  if (url === `/api/article/${SLUG}`) return json(OWNED);
  if (url === "/api/reader") return json({ experimentalSince: "2026-01-01T00:00:00.000Z" });
  if (url === "/api/jobs" && method === "POST") {
    posts.push(JSON.parse(body ?? "{}") as { slug: string; steps: string[] });
    return new Response(null, { status: 204 });
  }
  /* **The two paid Diagram POSTs, answered with an empty but real body.**
     Everything else that mutates gets a 204 below, and for these two that is a
     crash rather than a stub: `useProjection` reads `points` off the parsed
     answer and `DiagramPanel` asks it for `.length` on the next render. An
     empty answer is the honest one for phase A anyway — the artefacts are all
     missing here, and what these two scenarios are about is that the request
     was **made at all**, not what came back. */
  if (url.startsWith("/api/similar/") && method === "POST")
    return json({ model: "test-embed", blocks: 0, eligible: 0, omitted: 0, pairs: [] });
  if (url.startsWith("/api/projection/") && method === "POST")
    return json({
      model: "test-embed",
      blocks: 0,
      skipped: { nonProse: 0, tooShort: 0, capped: 0 },
      variance: [0, 0],
      k: 0,
      points: [],
    });
  if (method === "POST" || method === "PATCH" || method === "DELETE")
    return new Response(null, { status: 204 });
  if (url === "/api/jobs") return json({ jobs: [] });
  if (url.startsWith("/api/comments/")) return json({ comments: [] });
  if (url.startsWith("/api/chat/"))
    return json({ threads: fixtures === "populated" ? [CHAT_THREAD, LEARN_THREAD] : [] });
  if (url.startsWith("/api/search/"))
    return json({ runs: fixtures === "populated" ? SEARCHES : [] });
  if (url.startsWith("/api/referee/criteria/"))
    return json({ criteria: fixtures === "populated" ? CRITERIA : [], sourceHash: "hash" });
  const art = artefact(url);
  if (art) return art;
  return json({});
}

/* Dynamic, for the reason public-network-trace.test.tsx gives: the first import
   transforms the whole client graph, which is slow enough to blow a default
   timeout on whichever test happens to run first. */
const { App } = await import("../src/web/App.js");
const { resetForTests: resetExperimental } = await import("../src/web/experimental-store.js");
const { resetActivations, pendingActivation } = await import("../src/web/activation.js");
const { jobEngine } = await import("../src/web/jobEngine.js");

let host: HTMLDivElement;
let root: Root;

enableHistorySync();

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  posts.length = 0;
  mutations.length = 0;
  fixtures = "missing";
  profiled = false;
  sketchDrawn = false;
  resetActivations();
  jobEngine.reset();
  resetExperimental();
  /* The command bar is a native `<dialog>` and jsdom implements neither
     `showModal` nor `close`, while `open` is a real attribute — the same
     stand-in tests/feedback-dialog.test.tsx uses, for the same reason. Phase A
     presses through that bar as well as through the bar button (see
     `TRIGGERS`), so this file needs it too. */
  const dialogs = window.HTMLDialogElement?.prototype;
  if (dialogs) {
    dialogs.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
    };
    dialogs.close = function close(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    };
  }
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(
      reply(String(input), init?.method ?? "GET", (init?.body as string | undefined) ?? null),
    ),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function settle(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await act(async () => {
      await new Promise((go) => setTimeout(go, 0));
    });
  }
}

/** The whole app at the owner's article, exactly as `main.tsx` mounts it. */
/**
 * **`strict` is off for phase A, and that is a measurement decision.**
 *
 * `<StrictMode>` invokes every effect twice, so an effect-driven request
 * appears twice in `mutations` however many times the app really made it. The
 * money contract cannot count under that, and the first version of this file
 * answered by deduplicating — which made a mode that genuinely posted twice
 * indistinguishable from one that posted once (GPT Sol, F22). Discarding
 * cardinality to survive a harness artefact is the wrong trade: an accidental
 * duplicate inside one effect is money a reader actually pays.
 *
 * So the artefact is removed instead of its symptom. **Measured rather than
 * assumed**: with cardinality kept and StrictMode on, exactly one endpoint
 * doubled (`POST /api/similar/:slug`, Force's, from a mount effect); with
 * StrictMode off, all 28 tests pass with exact counts. That is the replay and
 * not a real double-spend — so there is no money bug here, and phase A can now
 * see one if it appears.
 *
 * Phase B keeps StrictMode, because it asserts what was *drawn* rather than
 * what was spent, and the double invocation is worth having there.
 */
async function open(search = "", { strict = true }: { strict?: boolean } = {}): Promise<void> {
  history.replaceState(null, "", `/read/${SLUG}${search}`);
  const tree = createElement(NuqsAdapter, null, createElement(App, null));
  await act(async () => {
    root.render(strict ? createElement(StrictMode, null, tree) : tree);
  });
  await act(async () => {
    for (const fn of [...authListeners]) fn("SIGNED_IN", { user: OWNER });
  });
  await settle();
}

/* **Marginalia is `?margin=1`, not a mode**, since 2026-10-01 (261001i): its
   press turns the column on and leaves `?mode=` alone, so from Plain it is
   read here as the view it opens. Every fixture this file presses from is Plain. */
const modeInUrl = (): string => {
  const query = new URLSearchParams(location.search);
  return query.get("mode") ?? (query.get("margin") === "1" ? "marginalia" : "plain");
};

/** `?mode=` is written behind nuqs' throttle, so a single read is a race. */
async function modeAfterPress(before: string): Promise<string> {
  for (let i = 0; i < 40 && modeInUrl() === before; i++) {
    await act(async () => {
      await new Promise((go) => setTimeout(go, 10));
    });
  }
  return modeInUrl();
}

/**
 * The real control a reader presses for this mode, found the way a screen
 * reader would find it: a radio, Marginalia's toggle after them (261001i), or
 * — for the five gathered there since 2026-10-07 (plan 261007c) — the mode's
 * item under More, which `modeDoor` opens to find.
 */
function modeButton(mode: Mode): HTMLElement {
  const label = MODE_LABEL[mode];
  const found = modeDoor(host, label);
  expect(found, `the bar must offer ${label}`).toBeDefined();
  return found as HTMLElement;
}

async function press(mode: Mode): Promise<void> {
  const before = modeInUrl();
  const button = modeButton(mode);
  await act(async () => button.click());
  await modeAfterPress(before);
  await settle();
}

/* ------------------------------------------------------- the two doors --

   Two surfaces open a mode, and phase A below runs the identical assertions
   through each. */

/**
 * **A way a reader opens a mode**, so that "and it costs the same from the
 * command bar" is the same sweep rather than a second, weaker one written
 * beside it.
 *
 * The command bar arrived on 2026-09-07 and its whole promise is Greg's answer
 * 1: pressing Enter on a row opens that mode *exactly as pressing its bar
 * button does — same activation, same generate-on-open, same cost*
 * (docs/plans/260906h-mode-catalog-and-a-command-bar.md).
 *
 * **A `pendingActivation` comparison would not have proved that**, and GPT Sol's
 * F4 is why this is here instead of in a cheap unit test: a token is not a
 * post (see `stillPending` above, and F12 before it), and Diagram's Force,
 * Drift and Trail spend through **mount-time POSTs that leave no token at
 * all**. The only instrument that can see those is the one already in this
 * file — the whole app, a stubbed `fetch`, and a list of what was asked for.
 *
 * The two doors share `activateMode` in Dock.tsx, which is what makes parity
 * *likely*; this is what makes it **checked**. If the bar ever grows its own
 * copy of the arming — a "cheap preview", a skipped token, a second POST — the
 * command-bar arm of the sweep goes red on the same four assertions the Dock
 * arm passes.
 */
interface Trigger {
  /** What the test name calls it. */
  readonly name: string;
  /** Open this mode, and come back when the page has settled. */
  press(mode: Mode): Promise<void>;
}

/**
 * The real bar button, found the way a screen reader would find it — and until
 * 2026-09-07 the only way in, which is why `press` above has the plain name.
 */
const BAR_BUTTON: Trigger = { name: "bar button", press };

/**
 * **The command bar**, reached through its own button in the bar rather than
 * through ⌘-K: the chord and the button set the same state, and the button is
 * the door a phone has. tests/command-bar.test.tsx owns the chord's own
 * contract (repeat, text fields, other modals, the drawer).
 *
 * The query typed is the mode's **whole label**, and the selection is asserted
 * before Enter rather than assumed. Labels are unique and a full label is a
 * label-prefix match, so the wanted mode is first — but "the sweep pressed
 * Enter on whatever happened to be at the top" is exactly the shape that turns
 * a money test green for the wrong reason.
 */
const COMMAND_BAR: Trigger = {
  name: "command bar",
  async press(mode: Mode): Promise<void> {
    const before = modeInUrl();
    const opener = host.querySelector<HTMLButtonElement>(".dock-commands");
    expect(opener, "the bar must draw a command-bar button").not.toBeNull();
    await act(async () => (opener as HTMLButtonElement).click());

    const box = host.querySelector<HTMLInputElement>("dialog.cmdbar input.cmdbar-input");
    expect(box, "the command bar must be open, with a box to type in").not.toBeNull();
    const field = box as HTMLInputElement;
    /* React's value tracker does not see a plain `.value =`, so the native
       setter goes first and the `input` event after — the standard workaround. */
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(field, MODE_LABEL[mode]);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const selected = field.getAttribute("aria-activedescendant");
    expect(selected, `typing "${MODE_LABEL[mode]}" selected nothing`).not.toBeNull();
    /* **`commandId` rather than the mode's own name**, because the row id is
       not the mode's name and this test found that out the hard way: the bar
       started prefixing the kind on 2026-09-07 (`mode:structure`) and every
       case here went red at once. A hand-spelled id format is a second copy of
       a decision made in `command-match.ts`; minting it the way the bar mints
       it is the version that cannot drift again. */
    expect(
      selected?.endsWith(`-${commandId(modeCommand(mode))}`),
      `typing "${MODE_LABEL[mode]}" selected ${selected} rather than ${mode}`,
    ).toBe(true);

    await act(async () => {
      field.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    await modeAfterPress(before);
    await settle();
  },
};

/** Both doors, and phase A runs the whole sweep through each of them. */
const TRIGGERS: readonly Trigger[] = [BAR_BUTTON, COMMAND_BAR];

/** Hidden either way, and screen-reader copies. Used on the element and inside it. */
const UNREADABLE = '[aria-hidden="true"], [hidden], [class*="sr-only"]';

/**
 * **What a reader can actually read.** `aria-hidden` and `hidden` subtrees and
 * screen-reader copies come out first — `StructureListPanel` alone draws five
 * `aria-hidden` copies of its rows to measure them, so raw `textContent` has
 * the list's rows on the page whether or not the visible list rendered at all.
 */
function readable(el: Element): string {
  /* **The element itself and everything above it, first.** Stripping hidden
     *descendants* says nothing about a band that is hidden as a whole: GPT Sol
     put `hidden` on the real Quotes `<aside>`, so not one reader could see any
     of it, and phase B stayed green (F14, 2026-09-06). `closest` matches the
     element as well as its ancestors, which is both halves of the fix. */
  if (el.closest(UNREADABLE)) return "";
  const copy = el.cloneNode(true) as HTMLElement;
  for (const unread of copy.querySelectorAll(UNREADABLE)) unread.remove();
  return copy.textContent ?? "";
}

/**
 * **The targets still holding a press nobody spent.**
 *
 * Phase A watches what a press *posts*, and a token is not a post: GPT Sol
 * changed Plain's row to arm `ideas` and the sweep stayed green, because no
 * Ideas panel was mounted to claim it (F12, 2026-09-06). An unclaimed token is
 * not harmless — a later Ideas mount can consume it and buy a run nobody
 * pressed for — so every scenario ends by asking whether the map is empty.
 */
function stillPending(): AutoRunTarget[] {
  return TARGETS.filter((target) => pendingActivation(SLUG, target) !== null);
}

/* ============================================================== phase A ====

   Artefacts missing. What opening each mode spends, from each of the two doors
   into it — see `TRIGGERS`. */

/**
 * **One press the sweep makes, and everything it is allowed to spend.**
 *
 * Both lists are exhaustive: what is not here must not happen. `spends` is the
 * half that did not exist until GPT Sol's F11, and the half Force, Drift and
 * Trail need — they post no job at all and still buy a model call.
 */
interface Press {
  /** The address the reader is at when the button is pressed. */
  search: string;
  /** The `steps` of the one `POST /api/jobs` the press must make, or `[]`. */
  steps: readonly string[];
  /**
   * **Any other job the page posts as it settles**, each one's `steps`. One
   * row has these: Marginalia, whose press buys the literature search and whose
   * column, once shown, asks for its relation words on arrival (plan 261029h).
   * Compared with `steps` as one list, in no particular order.
   */
  also?: readonly (readonly string[])[];
  /**
   * **Every paid request the press makes directly**, as `METHOD /path` —
   * everything the job queue is not, minus `FREE_MUTATIONS`. `[]` for a press
   * that buys nothing outside the queue, which is most of them.
   */
  spends: readonly string[];
}

/**
 * **A non-empty tuple**, and it is the type doing the work rather than a
 * comment: `presses: []` ran zero presses and passed, and `steps: []` on a
 * `posts` row asserted nothing (GPT Sol, F13, 2026-09-06). A positive claim
 * with no witness is not a weaker test, it is no test.
 */
type AtLeastOne<T> = readonly [T, ...T[]];

/**
 * **What pressing this mode's bar button must POST**, written from the product
 * rule and never from `MODE_TARGET`.
 *
 * Greg's rule is *"if the user clicks a mode that hasn't been run yet,
 * automatically run it"* — so a mode with a generated artefact behind it posts
 * its step, and a mode with nothing to generate posts nothing and says why.
 */
type Spend =
  /** One press, one job. The steps it must ask the queue for. */
  | { kind: "posts"; steps: AtLeastOne<string>; also?: readonly (readonly string[])[] }
  /**
   * The press arms something, but *which* thing depends on what the address bar
   * says — so the row lists the presses, one per picture, and every one of them
   * is exercised.
   */
  | { kind: "delegated"; presses: AtLeastOne<Press> }
  /** Nothing to arm, with the reason written out rather than left as a blank. */
  | { kind: "none"; why: string };

const SPENDS: Record<Mode, Spend> = {
  /* The way out of every other mode: the article and nothing else. */
  plain: { kind: "none", why: "the article and nothing else — there is nothing to generate" },
  /* The same tree again, in linked columns or one nested list. */
  structure: { kind: "none", why: "the columns and the list are that same tree; no model call" },
  /* The plain-words levels, which one job writes. Until 2026-10-02 the press
     armed nothing and the band waited on "Write it"; Greg asked that opening it
     start the run (7T, docs/plans/261002a-summary-generates-on-open.md).

     **Three presses since 2026-10-03**, when the thread became Summary's third
     view (plan 261003l): Summary opens on whichever view `?summary=` names, as
     Diagram does on its picture. On the thread the press arms nothing and the
     band writes the thread on *arrival*, by Greg's 2026-09-12 word (useArticleThread.ts
     § `useAutoRunOnArrival`) — one `thread` job either way, and no `simple`
     token left for a later Back to spend, which `stillPending` below watches. */
  summary: {
    kind: "delegated",
    presses: [
      { search: "", steps: ["simple"], spends: [] },
      { search: "?summary=fuller", steps: ["simple"], spends: [] },
      { search: "?summary=thread", steps: ["thread"], spends: [] },
    ],
  },
  /* The tree's questions, the arc and other modes' lists are read, never
     generated: a press that started the Ideas job here would be the bug. **The
     press buys the literature search** where none is stored, with the works
     cited first when they are missing too (Greg's answer to q-sxfwqq, plan
     261029h; tests/margin-press-starts-the-search.test.tsx). Its own relation
     words are asked for when the column is shown, which the press does, so
     that post is seen here too; the press does not arm them
     (tests/marginalia-relations-on-open.test.tsx). */
  marginalia: { kind: "posts", steps: ["bibliography", "situate"], also: [["relations"]] },
  /* The five artefact modes, each arming its own name. */
  glossary: { kind: "posts", steps: ["glossary"] },
  ideas: { kind: "posts", steps: ["ideas"] },
  quotes: { kind: "posts", steps: ["quotes"] },
  timeline: { kind: "posts", steps: ["timeline"] },
  /* **Five presses since 2026-10-11**, one per sub-mode, as Diagram's are
     one per picture: Sources opens on whichever `?sources=` names
     (plan 261009l). Bibliography, the default, is one model call over the
     article (Citations' row until then); Reception is the dearest press in the
     app, one call out to the open web (Debate's); Claims is its own list.
     Links reads markup already in the article and spends nothing. Not cited
     reads its stored search and spends nothing: its search is its own button,
     never a press that opens it (plan 261011ac, F1), so a `POST
     /api/related-work` here is red. Investigate (plan 261020n) arms nothing and
     sends nothing on arrival: each of its rows is one chat question on its
     own press, so a `POST /api/chat/…` here is red. Each press buys only its
     own sub-mode's work.

     **Since plan 261025h only the citations are ever bought by a press**:
     Where it sits, the bare address and the owner's default, arms them for its
     *What it builds on* (decision 8), as Bibliography does, and Reception's search and
     Claims' list are each their panel's own button (decision 6, GPT Sol's F5),
     so a `reception` or `sources-claims` POST here is red. */
  sources: {
    kind: "delegated",
    presses: [
      /* Since plan 261026g (spya-mfuz6g) the press on Where it sits is also
         the request for the search of the literature, after the citations. */
      { search: "", steps: ["bibliography", "situate"], spends: [] },
      { search: "?sources=bibliography", steps: ["bibliography"], spends: [] },
      { search: "?sources=not-cited", steps: [], spends: [] },
      { search: "?sources=links", steps: [], spends: [] },
      { search: "?sources=reception", steps: [], spends: [] },
      { search: "?sources=claims", steps: [], spends: [] },
      { search: "?sources=investigate", steps: [], spends: [] },
    ],
  },
  /* One model call over the article, like Ideas. */
  faq: { kind: "posts", steps: ["faq"] },
  /* One model call over the article, like FAQ (plan 261028c). */
  explanations: { kind: "posts", steps: ["explanations"] },
  /* **Three steps, and the first two are the point**: with no Quotes the
     route has nothing to order, and since stage 6 of plan 260928a it plans
     around the Ideas, so the one press asks for both first in the same job
     (`precededBy`, src/web/useSkim.ts). Phase A serves neither. */
  skim: { kind: "posts", steps: ["quotes", "ideas", "skim"] },
  /* **The one mode where the button and the target are not the same word**,
     and the one row where "what it costs" and "what it arms" are two questions.

     Diagram opens on whichever picture `?diagram=` names, so a press on the bar
     has to arm the picture that is about to mount — a row that armed only the
     default would be a lie about four fifths of the presses, and an expensive
     one. **All five are here**, because two of the three that arm nothing turn
     out to spend anyway: the picture's own hook buys an embedding on mount,
     with no token in front of it (src/web/activation.ts § `activationForDiagram`
     has what that means and why it is deliberate). `SPENDS` covered Sketch and
     Illustrated alone until GPT Sol's F11, 2026-09-06, and the prose it was
     written from said the geometries "cost nothing".

     Sketch is `search: ""` rather than `?diagram=sketch` on purpose: the
     default is what a reader who has never touched a chip gets. */
  diagram: {
    kind: "delegated",
    presses: [
      { search: "", steps: ["sketch"], spends: [] },
      { search: "?diagram=illustrated", steps: ["illustrated"], spends: [] },
      /* No artefact, so no job — and one embedding each, all the same. */
      { search: "?diagram=force", steps: [], spends: [`POST /api/similar/${SLUG}`] },
      { search: "?diagram=drift", steps: [], spends: [`POST /api/projection/${SLUG}`] },
      { search: "?diagram=trail", steps: [], spends: [`POST /api/projection/${SLUG}`] },
    ],
  },
  /* Nothing exists to fill until the reader has typed a question. */
  search: { kind: "none", why: "stores nothing until the reader types a criterion" },
  chat: { kind: "none", why: "stores nothing until the reader asks something" },
  /* These two open on a sub-mode that waits on somebody's own words, so there
     is no empty artefact for the press to fill; their chips arm for themselves
     one level down. */
  referee: {
    kind: "none",
    why: "opens on Criteria, which has nothing to run until the referee has written one",
  },
  learn: {
    kind: "none",
    why: "opens on Recall, which waits on the reader's own words before there is anything to say",
  },
};

/**
 * Every press a row asks for. A row that is not `delegated` is one press at the
 * bare address, and **must buy nothing outside the job queue** — that default
 * is what makes a new paid endpoint reachable from an existing mode a red test.
 */
function pressesFor(spend: Spend): Press[] {
  if (spend.kind === "delegated") return [...spend.presses];
  if (spend.kind === "posts") return [{ search: "", steps: spend.steps, ...(spend.also ? { also: spend.also } : {}), spends: [] }];
  return [{ search: "", steps: [], spends: [] }];
}

const PHASE_MS = 30_000;

/* **One sweep per door**, and the assertions inside are the same four either
   way — that identity is the test. See `Trigger`, and GPT Sol's F4, which is
   why cost parity is measured here rather than by comparing tokens. */
for (const trigger of TRIGGERS) {
  describe(`phase A — what opening each mode from the ${trigger.name} spends`, () => {
    for (const mode of MODES) {
      const spend = SPENDS[mode];
      it(
        `${mode}: ${spend.kind === "none" ? `spends nothing — ${spend.why}` : "arms what it says it arms"}`,
        async () => {
          let ran = 0;
          for (const want of pressesFor(spend)) {
            ran += 1;
            /* A fresh root per press: `root.render` reconciles rather than
               remounts, so a second address would inherit the first's mode. */
            await act(async () => root.unmount());
            host.remove();
            host = document.createElement("div");
            document.body.append(host);
            root = createRoot(host);
            posts.length = 0;
            mutations.length = 0;
            resetActivations();
            jobEngine.reset();
            /* Illustrated is painted from the Sketch, so its press can only arm
               anything on an article that has one. See `sketchDrawn`. */
            sketchDrawn = want.steps.includes("illustrated");

            await open(want.search, { strict: false });
            /* The positive control: the page is a working reader before the
               press, so "no POST" below is a settled page rather than an empty
               one. */
            expect(host.querySelector(".dock-modes"), "no bar to press").not.toBeNull();
            await trigger.press(mode);
            await settle();

            expect(modeInUrl(), `${mode}: the ${trigger.name} did not change mode`).toBe(mode);
            const byJson = (a: readonly string[], b: readonly string[]) =>
              JSON.stringify(a).localeCompare(JSON.stringify(b));
            const wanted = [...(want.steps.length === 0 ? [] : [want.steps]), ...(want.also ?? [])];
            expect(
              posts.map((p) => p.steps).sort(byJson),
              `${mode}${want.search}: what the ${trigger.name} asked the queue for`,
            ).toEqual(wanted.map((j) => [...j]).sort(byJson));
            /* The other half of the money, and the half nothing watched until
               2026-09-06: a paid request the press made for itself. */
            expect(
              paidPosts(),
              `${mode}${want.search}: what the ${trigger.name} bought outside the job queue`,
            ).toEqual([...want.spends].sort());
            /* And what it left **armed**. A token nobody claimed is money not yet
               spent rather than money not spent — see `stillPending`. */
            expect(
              stillPending(),
              `${mode}${want.search}: presses left armed and unclaimed after the page settled`,
            ).toEqual([]);

            /* The band's (i) is there before anything is in it — empty or
               running, not only populated (GPT Sol, plan review 261001m). */
            const draws = DRAWS[mode];
            if (draws.kind === "band" && draws.about === "corner") {
              const band = host.querySelector(draws.where);
              expect(band, `${mode}: no ${draws.where} before its artefact exists`).not.toBeNull();
              const corner = (band as Element).querySelectorAll(":scope > .band-about");
              expect(
                corner.length,
                `${mode}: not exactly one (i) in the corner before its artefact exists`,
              ).toBe(1);
              expect(
                corner[0],
                `${mode}: the (i) is not the band's first child before its artefact exists`,
              ).toBe((band as Element).firstElementChild);
            }
          }
          /* **Outside the loop**, because a table can promise a press and then
             list none, and a loop over nothing passes. See `AtLeastOne`. */
          expect(ran, `${mode}: the row named no press to make`).toBeGreaterThan(0);
        },
        PHASE_MS,
      );
    }
  });
}

/* Summary's row changed from `none` to `fixed/simple` in 261002a. Phase A
   proves the new press writes a missing artefact; this is the other half of
   the product rule, through both real doors: the token is consumed without a
   POST when those plain-words levels are already stored. */
describe("a stored Summary costs nothing to open", () => {
  for (const trigger of TRIGGERS) {
    it(`from the ${trigger.name}`, async () => {
      fixtures = "populated";
      await open("", { strict: false });

      await trigger.press("summary");

      expect(modeInUrl()).toBe("summary");
      expect(posts, "the stored Summary was written again").toEqual([]);
      expect(stillPending(), "the stored Summary left its press armed").toEqual([]);
    });
  }
});

/* ============================================================== phase B ====

   Artefacts populated. What each mode's controller actually drew. */

/**
 * **What the owner's own controller must have on screen**, on this file's
 * populated fixture — one row for **every** mode, with no exclusions.
 *
 * This was keyed `Exclude<Mode, (typeof NO_BAND_MODES)[number]>` off a
 * `NO_BAND_MODES` list until GPT Sol's F21, and that was the very mistake this
 * file exists to prevent, committed one level up. The list was read twice: once
 * to *excuse* a mode from having a row here, and once to *skip* it at run time.
 * So a fifteenth mode added to it needed no expectation, was skipped by phase
 * B, and — because the two absence tests were hand-written separately — got no
 * absence test either. A mode could be added, wired up wrongly, and pass
 * everything. Deriving the requirement and the skip from one list is exactly a
 * test that agrees with an omission.
 *
 * The union has no such door. Every mode is named, and **"draws no band" is a
 * decision written down with its own positive control** rather than an absence:
 *
 *  - `where` — the band, as a selector. Never nullable, or a mode that drew
 *    nothing could pass by saying so.
 *  - `says` — one string that must be readable **inside that band**, and it is
 *    a body literal invented in this file: not a heading, not a status line, not
 *    a button label, and never a sentence the empty state could draw.
 *  - `control` — for a bandless mode, what must be on screen *instead*. Not
 *    optional, because "no band" is also what a page that failed to load draws.
 */
/**
 * **Every band's (i), in its top-right corner** — `ModeSurface`'s `about`.
 * Greg, 2026-10-01 (spya-ucu35y): *"Each mode should have such an (i) icon"*;
 * docs/plans/261001m-every-mode-gets-an-i-in-its-top-right-corner.md. A row
 * says `"corner"`, or names why it is exempt — never neither, so a new band
 * cannot leave it out by omission.
 */
type About = "corner" | { exempt: string };

type Draws =
  | { kind: "band"; where: string; says: string; about: About }
  | {
      kind: "none";
      why: string;
      /* Spelled out rather than built from the mode. (Hierarchy needed
         `&cols=1` until it retired on 2026-09-29.) */
      query: string;
      control: { where: string; says: string };
    };

const DRAWS: Record<Mode, Draws> = {
  /* The article, and nothing over it. */
  plain: {
    kind: "none",
    why: "it leaves the article alone",
    query: "?mode=plain",
    control: { where: ".prose", says: PARAGRAPH },
  },
  /* **No band: a column right of the prose** — `?margin=1` since 2026-10-01, a
     switch beside the band rather than a mode (261001i). The control is its own
     stored relation word, drawn beside the paragraph it names — proving the new
     owner-only read reached `RelationWord`, not merely that an older note kind
     still draws. jsdom lays nothing out but `innerWidth` is 1024, so
     `fitMargin` gives the column room and the notes are drawn. */
  marginalia: {
    kind: "none",
    why: "its notes sit beside the prose, in the table's own cells",
    query: "?margin=1",
    control: { where: ".marg-relation", says: "but" },
  },
  /* The child node's title, from the tree in the payload — the one row this
     fixture's structure can produce. Deliberately **not** a gist: gists were in
     the columns beside the prose as well, so a gist would have passed over an
     empty band the moment the columns happened to be open. */
  /* **The part's title, and it is `OUTLINE_ROW` because the fixture has one
     depth-1 node and that is its title.** The name is from when Outline was a
     mode with its own row here; since 2026-09-10 Outline's list is Structure's
     narrow face, and jsdom — which lays nothing out, so the band reports no
     width — always gets the wide face, the columns. The list face is
     asserted in tests/structure-mode-faces.test.tsx instead, which gives the
     band a width.

     **This row can only ever prove column A**, and that is a limit of the
     fixture rather than of the table. The tree above has a root and one part and
     no section, so there is no depth-2 title to name and no reader position that
     puts column B on screen; a Structure that never rendered its right-hand
     column would satisfy this row exactly. Widening the fixture would change
     what Summary draws in the same run, so the other half
     is asserted in a file of its own —
     tests/structure-panel-draws-both-columns.test.tsx, which mounts the panel on
     a two-part tree and reads both columns by position. GPT Sol's review of the
     plan, finding 8.

     Structure draws `aria-hidden` measuring copies of both its columns, exactly
     as its list face does, so this row depends on `readable()` stripping them — the
     trap documented on `BAND_SAYS` in tests/public-network-trace.test.tsx. Read
     raw, a `textContent` assertion here would be satisfied by a panel whose
     visible columns rendered nothing at all. */
  structure: { kind: "band", where: ".mode-band.struct", says: OUTLINE_ROW, about: "corner" },
  /* The default level's first paragraph, off `/api/simple/` — the outline
     that drew the root's gist here went on 2026-10-01 (plan 261001p). */
  summary: { kind: "band", where: ".mode-band.summ", says: BRIEF_PARA, about: "corner" },
  /* An entry's name, which is what a closed row shows — a canary the panel
     cannot draw without having drawn the list. */
  glossary: { kind: "band", where: ".mode-band.gloss", says: GLOSSARY_TERM, about: "corner" },
  /* The idea's **name** rather than its statement, for the same reason. */
  ideas: { kind: "band", where: ".mode-band.ideas", says: IDEA_NAME, about: "corner" },
  /* **The line itself, and it had to be**: the panel draws the quoted words and
     not the model's reason for choosing them. See `QUOTE_LINE`. */
  quotes: { kind: "band", where: ".mode-band.quotes", says: QUOTE_LINE, about: "corner" },
  /* The event's label. The dating phrase beside it is drawn too, but a label is
     the row's own content where a phrase could come from a formatter. */
  timeline: { kind: "band", where: ".mode-band.timeline", says: TIMELINE_LABEL, about: "corner" },
  /* Sources opens on Bibliography: a work's title — the row's own
     content, not the order buttons or the foot's sentences, which are
     constants a panel with no rows still draws. Reception's row is
     `SOURCES_VIEWS_DRAW` below, since this table asks of the default
     view only (GPT Sol's F4 on plan 261009l). */
  sources: { kind: "band", where: ".mode-band.sources", says: CITATION_TITLE, about: "corner" },
  faq: { kind: "band", where: ".mode-band.faq", says: FAQ_QUESTION, about: "corner" },
  explanations: { kind: "band", where: ".mode-band.expl", says: EXPLANATION_TEXT, about: "corner" },
  skim: { kind: "band", where: ".mode-band.skim", says: SKIM_ROLE, about: "corner" },
  /* A node **inside** the drawing, not the drawing's title: a title is drawn
     from the artefact's header and survives a scene that painted nothing. */
  diagram: { kind: "band", where: ".mode-band.diag", says: SKETCH_NODE, about: "corner" },
  /* The owner's own saved question. Asserting the band's *"Search"* heading
     would pass over an empty `<aside>`. */
  search: { kind: "band", where: ".mode-band.srch", says: SEARCH_CRITERION, about: "corner" },
  /* The referee's own criterion, off the saved list — and the band opens on
     Criteria, so this is the sub-mode a press actually lands on. */
  referee: { kind: "band", where: ".mode-band.referee", says: CRITERION_TEXT, about: "corner" },
  /* **The two conversation bands share a component and a class**, so the
     negation is what keeps these two rows apart: Learn's band carries
     `learn` as well as `chat`, and without `:not()` a Learn panel drawn
     in Chat's place would satisfy this row. */
  chat: { kind: "band", where: ".mode-band.chat:not(.learn)", says: CHAT_TITLE, about: "corner" },
  /* Recall, which is the half Learn opens on — and since plan 261001m it
     opens the reader's one Learn conversation rather than a list, under a
     header that says "Learn", so the thing to find is the answer in it
     rather than the thread's title. */
  learn: { kind: "band", where: ".mode-band.learn", says: LEARN_ANSWER, about: "corner" },
};

/**
 * **Sources' seven sub-modes**, each drawn by its real controller — `DRAWS`
 * asks of the default view only, Where it sits since plan 261025h, so
 * Bibliography, Not cited, Links, Reception, Claims and Investigate get rows
 * here too (GPT Sol's F4 on plan 261009l; Investigate's is F7 on plan 261020n,
 * and names Investigate's own class and content). One band in every view,
 * with one (i), the panel's: the chip row is that band's header, never a
 * surface of its own. The owner's chips are three (plan 261025h, decision 7).
 */
const SOURCES_VIEWS_DRAW: readonly { search: string; where: string; says: string }[] = [
  { search: "?mode=sources", where: ".mode-band.sources.where", says: SITUATE_RUN },
  /* The sources digest, behind the switch this file turns on (plan 261030b). */
  { search: "?mode=sources&sources=digest", where: ".mode-band.sources.digest", says: DIGEST_RUN },
  { search: "?mode=sources&sources=bibliography", where: ".mode-band.sources.bibliography", says: CITATION_TITLE },
  { search: "?mode=sources&sources=not-cited", where: ".mode-band.sources.not-cited", says: RELATED_TITLE },
  { search: "?mode=sources&sources=links", where: ".mode-band.sources.links", says: LINK_PHRASE },
  { search: "?mode=sources&sources=reception", where: ".mode-band.sources.rcp", says: RECEPTION_TITLE },
  { search: "?mode=sources&sources=claims", where: ".mode-band.sources.rcp", says: CLAIM_STATEMENT },
  { search: "?mode=sources&sources=investigate", where: ".mode-band.sources.investigate:not(.rcp)", says: INVESTIGATE_SUGGESTED },
];

describe("phase B — Sources' seven sub-modes", () => {
  for (const view of SOURCES_VIEWS_DRAW) {
    it(
      `${view.search}: one band, its own body, the chip row as its head and one (i)`,
      async () => {
        fixtures = "populated";
        await open(view.search);
        expect(host.querySelectorAll(".mode-band"), `${view.search}: not exactly one band`).toHaveLength(1);
        const band = host.querySelector(view.where);
        expect(band, `${view.search}: no ${view.where}`).not.toBeNull();
        expect(readable(band as Element)).toContain(view.says);
        expect((band as Element).querySelectorAll(":scope > .band-about")).toHaveLength(1);
        const chips = (band as Element).querySelectorAll(":scope > .band-head .rcp-views [role='radio']");
        expect([...chips].map((c) => c.textContent?.replace(/\d+$/, ""))).toEqual([
          "Where it sits",
          /* Behind the experimental switch, which this file turns on (plan 261030b). */
          "Digest",
          "Bibliography",
          "Links",
        ]);
      },
      PHASE_MS,
    );
  }
});

describe("phase B — what each mode's real controller drew", () => {
  for (const mode of MODES) {
    const row = DRAWS[mode];

    if (row.kind === "none") {
      it(
        `${mode}: draws no band, because ${row.why}`,
        async () => {
          fixtures = "populated";
          await open(row.query);

          /* The control first, and it is the whole of the test. "No band" is
             also what a page that failed to load draws, so the absence below
             means nothing until something only this mode puts on screen has
             been found. */
          expect(row.control.says.trim(), `${mode}: the row named no control`).not.toBe("");
          const shown = [...host.querySelectorAll(row.control.where)].map(readable).join("\n");
          expect(shown, `${mode}: ${row.control.where} drew nothing`).toContain(row.control.says);

          expect(host.querySelector(".mode-band"), `${mode} opened a band`).toBeNull();
        },
        PHASE_MS,
      );
      continue;
    }

    it(
      `${mode}: draws its own body in ${row.where}`,
      async () => {
        fixtures = "populated";
        await open(`?mode=${mode}`);

        /* `toContain("")` is true of every string, the empty one included, so
           an empty `says` would assert nothing at all — GPT Sol, F13. The type
           cannot catch a string that is only spaces; this can. */
        expect(row.says.trim(), `${mode}: the row named nothing to look for`).not.toBe("");

        const band = host.querySelector(row.where);
        expect(band, `${mode}: no ${row.where} on the page`).not.toBeNull();
        expect(readable(band as Element), `${mode}: the band drew no body`).toContain(row.says);

        /* Who wrote it belongs in the (i), not on the band — the line Greg's
           report was about was the thread's "Written by claude-sonnet-5 · …". */
        expect(readable(band as Element), `${mode}: provenance on the band`).not.toMatch(/Written by /);

        /* The (i): one, a direct child of the band (the corner, not some row's
           end), and a card with words in it once pressed. */
        const corner = (band as Element).querySelectorAll(":scope > .band-about");
        if (row.about !== "corner") {
          expect(row.about.exempt.trim(), `${mode}: an exemption with no reason`).not.toBe("");
          expect(corner.length, `${mode} is exempt and still drew a corner (i)`).toBe(0);
          return;
        }
        expect(corner.length, `${mode}: no (i) in the band's corner`).toBe(1);
        expect(corner[0], `${mode}: the (i) is not the band's first child`).toBe((band as Element).firstElementChild);
        expect((band as Element).querySelectorAll(".band-about").length, `${mode}: a second (i)`).toBe(1);
        /* Nothing here was written for a profile, so no badge — and with none,
           the corner keeps no room for one (mode-band.css asks `:has()`). The
           profiled half is the sweep below. */
        expect((band as Element).querySelectorAll(".prof-badge").length, `${mode}: a badge on an unprofiled band`).toBe(0);
        await act(async () => (corner[0] as HTMLButtonElement).click());
        const card = document.querySelector(".band-about-card");
        expect(card?.textContent?.trim() ?? "", `${mode}: the (i) opened an empty card`).not.toBe("");
      },
      PHASE_MS,
    );
  }

});

/* **Summary's second band.** The thread was a row of `DRAWS` while it was a
   mode (2026-09-29 to 2026-10-03); it is Summary's Thread view now, behind
   `?summary=thread`, and `DRAWS.summary` above can name only one body. So the
   same checks, on the other one. `.article-thread` and not `.gloss`: the panel's
   feature string is `"summ gloss article-thread"`, and `.gloss` alone would also match
   Glossary's band. */
const THREAD_VIEW = { search: "?mode=summary&summary=thread", where: ".mode-band.summ.article-thread" } as const;

describe("phase B — Summary's Thread view", () => {
  it(
    "draws the thread's own body, under Summary's control row, with one (i) in the corner",
    async () => {
      fixtures = "populated";
      await open(THREAD_VIEW.search);

      const band = host.querySelector(THREAD_VIEW.where);
      expect(band, `no ${THREAD_VIEW.where} on the page`).not.toBeNull();
      /* A post's own words, off the thread in the payload. */
      expect(readable(band as Element), "the band drew no thread").toContain(THREAD_POST);
      expect(readable(band as Element), "the paragraphs were drawn too").not.toContain(BRIEF_PARA);
      expect(host.querySelectorAll(".mode-band"), "one band").toHaveLength(1);
      expect(readable(band as Element), "provenance on the band").not.toMatch(/Written by /);

      const corner = (band as Element).querySelectorAll(":scope > .band-about");
      expect(corner.length, "no (i) in the band's corner").toBe(1);
      expect(corner[0], "the (i) is not the band's first child").toBe((band as Element).firstElementChild);
      expect((band as Element).querySelectorAll(".band-about").length, "a second (i)").toBe(1);
      expect((band as Element).querySelectorAll(".prof-badge").length, "a badge on an unprofiled band").toBe(0);

      /* The control, in the row the paragraphs' view has it in. */
      const row = corner[0]?.nextElementSibling;
      expect(row?.className, "the control row is not the band's first row").toBe("summ-controls");
      expect(
        [...(row?.querySelectorAll('[role="radio"]') ?? [])].map((b) => [b.textContent, b.getAttribute("aria-checked")]),
      ).toEqual([
        ["Brief", "false"],
        ["Fuller", "false"],
        ["Thread", "true"],
      ]);

      /* The card opens with Summary's words and goes on to the thread's own. */
      await act(async () => (corner[0] as HTMLButtonElement).click());
      const card = document.querySelector(".band-about-card")?.textContent ?? "";
      expect(card).toContain(MODE_CATALOG.summary.how);
      expect(card, "the thread's counts left the (i)").toMatch(/\d+ posts?/);
    },
    PHASE_MS,
  );
});

/* ================================================= the badge in the corner ==
   **The owner's profile icon sits beside the (i), in every mode
   that draws one** — `ModeSurface`'s `profile`, since 2026-10-02. Greg
   (spya-hf4svm): *"their position/sizing/alignment looks a bit off … make this
   reusable/template as part of creating new modes"*. Each mode used to put it
   in its own row, in five different places.

   `PROFILED` is written from the product, not derived from the code: the modes
   whose artefact can be written for the reader's profile and that show it in
   the band. Sketch is the named exception — its badge is in its picture's own
   toolbar, plan 261002e § Deferred. */
const PROFILED = ["summary", "glossary", "ideas", "quotes", "explanations"] as const satisfies readonly Mode[];

/** Each profiled band: a mode's, by its `DRAWS` row — and Summary's thread, which has no row. */
const PROFILED_BANDS: readonly { name: string; search: string; where: string; says: string }[] = [
  ...PROFILED.map((mode) => {
    const row = DRAWS[mode];
    if (row.kind !== "band") throw new Error(`${mode} draws no band`);
    return { name: mode, search: `?mode=${mode}`, where: row.where, says: row.says };
  }),
  { name: "summary's thread", search: THREAD_VIEW.search, where: THREAD_VIEW.where, says: THREAD_POST },
];

describe("the profile icon sits in the band's corner", () => {
  for (const { name: mode, search, where, says } of PROFILED_BANDS) {
    it(
      `${mode}: one badge, a direct child of the band, right after the (i)`,
      async () => {
        fixtures = "populated";
        profiled = true;
        await open(search);
        const row = { where, says };
        const band = host.querySelector(row.where);
        expect(band, `${mode}: no ${row.where} on the page`).not.toBeNull();
        expect(readable(band as Element), `${mode}: the band drew no body`).toContain(row.says);
        const badges = (band as Element).querySelectorAll(".prof-badge");
        expect(badges.length, `${mode}: not exactly one badge in the band`).toBe(1);
        expect(badges[0]?.parentElement, `${mode}: the badge is inside a row, not the corner`).toBe(band);
        expect(
          badges[0]?.previousElementSibling?.classList.contains("band-about"),
          `${mode}: the badge does not follow the (i)`,
        ).toBe(true);
      },
      PHASE_MS,
    );
  }
});

/* The two modes that draw no band used to be checked here, in tests written by
   hand beside the table rather than generated from it. They are rows in `DRAWS`
   now — GPT Sol's F21. Two hand-written tests cover the two modes somebody
   thought of; a `kind: "none"` row is *required of every mode that claims to
   draw nothing*, and carries the positive control with it. */

/* ===================================================== the notes beside a band ==
   **Marginalia's column beside a band** — `?margin=1`, since 2026-10-01
   (docs/plans/261001i-annotations-column-beside-a-band-mode.md). The width
   arithmetic is swept in tests/layout-margin.test.ts; this is the page: the two
   drawn together where they fit, the band winning where they do not, and an
   old `?mode=annotations` link turning into the notes. */
describe("the notes beside a band", () => {
  const atWidth = async (width: number, search: string) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    fixtures = "populated";
    await open(search);
  };
  afterEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
  });
  const notes = () => host.querySelectorAll("[data-marg-note]").length;
  const line = () => host.querySelector(".marg-narrow")?.textContent ?? null;

  it("draws the band and the notes together where both fit", async () => {
    await atWidth(1024, "?mode=glossary&margin=1");
    expect(host.querySelector(".mode-band"), "no band").not.toBeNull();
    expect(notes(), "no notes beside the band").toBeGreaterThan(0);
    expect(line()).toBeNull();
  }, PHASE_MS);

  it("gives the band the room below 900px, and says how to get the notes back", async () => {
    await atWidth(800, "?mode=glossary&margin=1");
    expect(host.querySelector(".mode-band"), "no band").not.toBeNull();
    expect(notes()).toBe(0);
    expect(line()).toContain("swap them in for the panel");
  }, PHASE_MS);

  /* The line can be dismissed and goes by itself (spya-u264yb, 261006i; its
     clock is in tests/marginalia-narrow-notice.test.tsx). What only the page
     can show is that it is drawn afresh, so shown again, when a band that
     covered the window is closed: under a covering band there is no line at
     all. 590px is under the 612 the notes need alone (GPT Sol's F2). */
  it("shows the line again, with its Dismiss, when a covering band is closed", async () => {
    await atWidth(590, "?margin=1");
    const dismiss = host.querySelector<HTMLButtonElement>(".marg-narrow button[aria-label='Dismiss']");
    expect(dismiss, "the line has no way to be dismissed").not.toBeNull();
    await act(async () => dismiss?.click());
    expect(host.querySelector(".marg-narrow.is-gone"), "Dismiss did nothing").not.toBeNull();

    await press("glossary");
    expect(host.querySelector(".mode-band"), "no band").not.toBeNull();
    expect(line(), "a line was drawn over a covering band").toBeNull();

    /* A second press closes the band. Not Plain, which closes the notes too. */
    await press("glossary");
    expect(host.querySelector(".mode-band")).toBeNull();
    expect(line()).toContain("they sit to the right of the text");
    expect(host.querySelector(".marg-narrow.is-gone"), "the line came back already gone").toBeNull();
  }, PHASE_MS);

  /* Greg, 7P: *"whichever has been activated most recently trumps/swaps out
     the other"*. Pressing a band already wins; this is pressing the notes
     (261001k). */
  it("swaps the band out for the notes when Marginalia is pressed below 900px", async () => {
    await atWidth(800, "?mode=glossary");
    await press("marginalia");
    for (let i = 0; i < 40 && host.querySelector(".mode-band") !== null; i++) await settle();
    const query = new URLSearchParams(location.search);
    expect(query.get("margin")).toBe("1");
    expect(query.get("mode")).toBeNull();
    expect(host.querySelector(".mode-band"), "the band should have closed").toBeNull();
    expect(notes(), "no notes after the swap").toBeGreaterThan(0);
  }, PHASE_MS);

  it("undoes the combined swap with one Back step", async () => {
    await atWidth(800, "?mode=glossary");
    await press("marginalia");
    expect(location.search).toContain("margin=1");

    await act(async () => history.back());
    for (let i = 0; i < 40 && new URLSearchParams(location.search).get("mode") !== "glossary"; i++)
      await settle(1);

    const query = new URLSearchParams(location.search);
    expect(query.get("mode")).toBe("glossary");
    expect(query.get("margin"), "Back restored an intermediate half of the swap").toBeNull();
    expect(host.querySelector(".mode-band"), "Back did not restore the band").not.toBeNull();
  }, PHASE_MS);

  it("brings back notes hidden behind a band rather than turning them off", async () => {
    await atWidth(800, "?mode=glossary&margin=1");
    expect(notes()).toBe(0);
    await press("marginalia");
    for (let i = 0; i < 40 && host.querySelector(".mode-band") !== null; i++) await settle();
    expect(new URLSearchParams(location.search).get("margin")).toBe("1");
    expect(host.querySelector(".mode-band")).toBeNull();
    expect(notes()).toBeGreaterThan(0);
  }, PHASE_MS);

  it("leaves the band open where both fit", async () => {
    await atWidth(1024, "?mode=glossary");
    await press("marginalia");
    const query = new URLSearchParams(location.search);
    expect(query.get("mode")).toBe("glossary");
    expect(query.get("margin")).toBe("1");
    expect(host.querySelector(".mode-band")).not.toBeNull();
    expect(notes()).toBeGreaterThan(0);
  }, PHASE_MS);

  /* The whole back-and-forth, one history entry a press (GPT Sol on the plan,
     finding 5): the swap writes `mode` and `margin` together. */
  it("swaps each way on each press, one history entry each", async () => {
    await atWidth(800, "?mode=glossary");
    const url = () => {
      const q = new URLSearchParams(location.search);
      return `${q.get("mode") ?? "plain"}/${q.get("margin") ?? "-"}`;
    };
    const step = async (mode: Mode, want: string) => {
      const before = history.length;
      await act(async () => modeButton(mode).click());
      for (let i = 0; i < 40 && url() !== want; i++) await settle(1);
      expect(url(), `after ${mode}`).toBe(want);
      expect(history.length - before, `entries for ${mode}`).toBe(1);
    };
    await step("marginalia", "plain/1");
    await step("glossary", "glossary/1");
    await step("marginalia", "plain/1");
    await step("marginalia", "plain/-");
  }, PHASE_MS);

  it("leaves a phone's band open, where the notes do not fit even alone", async () => {
    await atWidth(390, "?mode=glossary");
    await press("marginalia");
    await settle();
    expect(host.querySelector(".mode-band"), "the band closed for nothing").not.toBeNull();
  }, PHASE_MS);

  it("draws no line over a band that covers the window", async () => {
    await atWidth(390, "?mode=glossary&margin=1");
    expect(host.querySelector(".mode-band"), "no band").not.toBeNull();
    expect(notes()).toBe(0);
    expect(line()).toBeNull();
  }, PHASE_MS);

  it("opens an old ?mode=annotations link as Plain with the notes on", async () => {
    await atWidth(1024, "?mode=annotations");
    const query = new URLSearchParams(location.search);
    expect(query.get("mode")).toBeNull();
    expect(query.get("margin")).toBe("1");
    expect(host.querySelector(".mode-band")).toBeNull();
    expect(notes()).toBeGreaterThan(0);
  }, PHASE_MS);

  /* The mode's own word since 261001n takes the same road as the old one
     (`isMarginaliaModeWord`): the notes on, and no `mode=` left behind. */
  it("opens a ?mode=marginalia link as Plain with the notes on", async () => {
    await atWidth(1024, "?mode=marginalia");
    const query = new URLSearchParams(location.search);
    expect(query.get("mode")).toBeNull();
    expect(query.get("margin")).toBe("1");
    expect(host.querySelector(".mode-band")).toBeNull();
    expect(notes()).toBeGreaterThan(0);
  }, PHASE_MS);
});

/** Review 261003l: exercise the real Reader callback and Dock prop, including
 * nuqs's frame before the URL flush. A band-only harness cannot catch a
 * missing prop or a second arming path in Reader. */
describe("Summary Thread through the real Reader", () => {
  function chooseSegment(label: string): void {
    const button = [...host.querySelectorAll<HTMLButtonElement>('.summ-views [role="radio"]')]
      .find((b) => b.textContent === label);
    expect(button).toBeDefined();
    act(() => button!.click());
  }

  function takeCommand(query: string, kind: string): void {
    const opener = host.querySelector<HTMLButtonElement>(".dock-commands");
    expect(opener).not.toBeNull();
    act(() => opener!.click());
    const input = host.querySelector<HTMLInputElement>("dialog.cmdbar input.cmdbar-input");
    expect(input).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter!.call(input, query);
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelector<HTMLElement>('dialog.cmdbar [role="option"]')?.dataset.kind).toBe(kind);
    act(() => input!.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Enter", bubbles: true, cancelable: true,
    })));
  }

  async function waitFor(check: () => boolean): Promise<void> {
    for (let i = 0; i < 100 && !check(); i++) {
      await act(async () => { await new Promise((go) => setTimeout(go, 10)); });
    }
    expect(check()).toBe(true);
    await settle();
  }

  it("a Summary command immediately after Thread leaves no token for Back (F1)", async () => {
    await open("?mode=summary");
    expect(posts).toEqual([]);
    expect(host.querySelector(".simple-scroll")).not.toBeNull();
    chooseSegment("Thread");
    expect(host.querySelector(".mode-band.article-thread")).not.toBeNull();
    expect(new URLSearchParams(location.search).get("summary")).toBeNull();
    takeCommand("summary", "mode");
    await settle();
    expect(stillPending()).toEqual([]);
    expect(posts.map((p) => p.steps)).toEqual([["thread"]]);
    await waitFor(() => new URLSearchParams(location.search).get("summary") === "thread");
    act(() => history.back());
    await waitFor(() => host.querySelector(".simple-scroll") !== null);
    expect(posts.map((p) => p.steps)).toEqual([["thread"]]);
    expect(stillPending()).toEqual([]);
    chooseSegment("Brief");
    await settle();
    expect(posts.map((p) => p.steps)).toEqual([["thread"], ["simple"]]);
  });

  it("tweets plus Enter replaces Fuller with Thread and never arms simple", async () => {
    await open("?mode=summary&summary=fuller");
    expect(posts).toEqual([]);
    takeCommand("tweets", "submode");
    await waitFor(() => new URLSearchParams(location.search).get("summary") === "thread");
    expect(host.querySelector(".mode-band.article-thread")).not.toBeNull();
    expect(posts.map((p) => p.steps)).toEqual([["thread"]]);
    expect(stillPending()).toEqual([]);
  });

  /* The same frame, for the older sub-mode: F8 of the same review, and
     docs/postmortems/261003f-activation-targets-read-from-delayed-urls-can-outlive-their-presses.md.
     Force is mounted, the address still says Sketch, and a Diagram press armed
     from the address leaves a `sketch` token nothing claims until Back mounts
     the Sketch and buys a drawing nobody pressed for. The token and the job
     are asserted apart: the first is the hazard, the second the charge. */
  it("a Diagram command immediately after Force leaves no sketch token for Back (F8)", async () => {
    await open("?mode=diagram");
    expect(posts).toEqual([]);
    const force = [...host.querySelectorAll<HTMLButtonElement>('.diag-kinds [role="radio"]')]
      .find((b) => b.textContent?.includes("Force"));
    expect(force, "the fixture has the experimental switch on, so Force is drawn").toBeDefined();
    act(() => force!.click());
    expect(force!.getAttribute("aria-checked")).toBe("true");
    expect(new URLSearchParams(location.search).get("diagram")).toBeNull();
    takeCommand("diagram", "mode");
    expect(stillPending()).toEqual([]);
    await waitFor(() => new URLSearchParams(location.search).get("diagram") === "force");
    expect(stillPending()).toEqual([]);
    act(() => history.back());
    await waitFor(() => new URLSearchParams(location.search).get("diagram") === null);
    await settle();
    expect(posts.map((p) => p.steps)).toEqual([]);
    expect(stillPending()).toEqual([]);
  });
});
