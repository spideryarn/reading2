/**
 * **Three sentences, and they must not become one.**
 *
 * The worked example of the failure is Notion: unpublishing a page makes every
 * old link land on a plain *"page could not be found"*, so *never existed*,
 * *was unshared* and *you may not see it* are all answered identically and the
 * visitor learns nothing. The products that get it right name the cause — Loom
 * says *"Due to the privacy settings for this video, it cannot be played here
 * at this time"*; Google Docs pairs *"View only"* with *"Request edit access"*.
 * docs/research/260828a-public-access-how-others-do-it.md.
 *
 * They live in the reading view, in the comments drawer and on a page of their
 * own, so no single component renders them all and could be tested for telling
 * them apart. That is why `visitorGap` is a pure function, and this is the test
 * it exists for.
 *
 * ## What slice 1b changed here, and why this file asserts policy rather than
 * membership
 *
 * There were five members and there are three. `not-yet-public` said *it exists
 * and a shared link does not carry it yet*, and a shared link carries all four
 * artefacts now; `availability-unknown` said *we could not find out*, and the
 * second request that could fail is gone. So the interesting answer for an
 * artefact is `null` — nothing stands in the way — and the sweeps below are
 * about **what the policy is**, never about how many members the union has. A
 * union can grow a member that says nothing new, and a count would go green on
 * exactly that.
 *
 * ## One test went with the fall-through, 2026-09-02
 *
 * *"never shows a visitor a bare mode id where a product noun belongs"* existed
 * because `visitorGap` ended in a fail-closed fall-through that had only the
 * mode id to hand `ownersOnly` — which is how a visitor came to read *"referee
 * is for whoever added this article"*. There is no fall-through: the policy is
 * a total `Record<Mode, VisitorPolicy>`, an unlisted mode does not compile, and
 * the owner-facing word is `MODE_LABEL[mode]`, so restating that here would
 * assert the implementation back at itself. What it was really protecting — that
 * the visitor reads a product noun — is *"calls referee Referee"* below, which
 * checks the whole sentence against the wording somebody chose. The sweeps over
 * `MODES` are unaffected; two of them remain.
 * docs/plans/260902o-adding-a-mode-the-recurring-edits-and-how-to-make-them-one.md § T1.3.
 *
 * **The assertions are about the `kind`, not the prose**, following the rule
 * docs/project/copy.md sets for the failure messages: copy should stay
 * rewritable without turning a test red, and a test that pins a sentence
 * quietly makes the sentence permanent. The one place strings are checked is
 * the distinctness sweep at the bottom, which asserts that the three differ
 * from each other rather than that any of them says a particular thing.
 */
import { describe, expect, it } from "vitest";
import { ownersOnly } from "../src/messages.js";
import type { PublicArticle, PublicArtefacts } from "../src/public-types.js";
import { artefactsIn, artefactsOf } from "../src/web/public-artefacts.js";
import { MODES, type Mode } from "../src/web/params.js";
import {
  anAccountWouldHelp,
  markedModes,
  notBuiltGap,
  visitorGap,
  visitorSentence,
  type VisitorGap,
} from "../src/web/visitor.js";

const NOTHING_BUILT: PublicArtefacts = {
  arc: false,
  tweets: false,
  glossary: false,
  ideas: false,
  quotes: false,
  timeline: false,
  sketch: false,
  skim: false,
  faq: false,
  simpleSummary: false,
  bibliography: false,
  reception: false,
};
const EVERYTHING_BUILT: PublicArtefacts = {
  arc: true,
  tweets: true,
  glossary: true,
  ideas: true,
  quotes: true,
  timeline: true,
  sketch: true,
  skim: true,
  faq: true,
  simpleSummary: true,
  bibliography: true,
  reception: true,
};

/**
 * **Exactly one artefact built, and it is the only shape that can catch a
 * crossed wire.**
 *
 * The two fixtures above correlate everything — all `false` or all `true` — so
 * a mode reading the *wrong* flag gives the identical answer for both and every
 * test in this file stays green. GPT Sol named that mutation exactly:
 * *"map `ideas.has` to `quotes`"*.
 *
 * A single mixed fixture is not enough either, and I wrote one before checking:
 * the flags are booleans, so any two artefacts that happen to share a value are
 * still freely swappable. Two of them were both `false` in it, which
 * is precisely the pair Sol named — the control passed, and the comment
 * claiming *"no single swap produces the same table"* was simply false.
 *
 * One fixture per artefact is the shape that works: with only `ideas` built,
 * any mode reading anything other than `ideas` answers *not built* where the
 * truth is *here it is*.
 */
function only(built: keyof PublicArtefacts): PublicArtefacts {
  return {
    arc: built === "arc",
    tweets: built === "tweets",
    quotes: built === "quotes",
    glossary: built === "glossary",
    ideas: built === "ideas",
    timeline: built === "timeline",
    sketch: built === "sketch",
    skim: built === "skim",
    faq: built === "faq",
    simpleSummary: built === "simpleSummary",
    bibliography: built === "bibliography",
    reception: built === "reception",
  };
}

/**
 * **Every mode a visitor may not see, and why — written down.**
 *
 * The countermeasure postmortem 260929a ranks first: four modes went
 * `owners-only` for the cost of *making* their output, which a visitor never
 * pays, and nobody was ever asked *why may a visitor not see what it stored?*
 * (docs/postmortems/260929a-one-policy-row-decided-who-may-make-a-mode-and-who-may-see-it.md).
 * A mode that stores what it generates is shown from the payload; `owners-only`
 * is for a mode whose stored output is the reader's own. So each row here is
 * that reason, and the test below fails the day a fifth `owners-only` mode
 * appears until somebody writes its line — or makes it an artefact mode.
 */
const OWNERS_ONLY: Partial<Record<Mode, string>> = {
  chat: "the owner's own conversation, built with their profile — and every turn is a model call",
  learn:
    "Recall is the owner's own answers, built with their profile; Quiz was excluded by Greg on 2026-09-29 as not small (plan 260929c § Decided)",
  referee: "the owner's own criteria, poles and marks on an unpublished paper — a reviewer's private working",
  /* **The one generated artefact here, and a decision rather than a staging
     default** (plan 261028c, GPT Sol's PR-4): written for the owner's profile,
     about where *they* would get stuck, and nothing of it is published — there
     is no public projection to refuse. A visitor's copy is the plan's named
     follow-up if Greg wants one. */
  explanations:
    "where the owner, by their profile, is likely to get stuck — written for them and never published (plan 261028c § Not built: a visitor's copy)",
};

describe("the modes a visitor may not see", () => {
  it("names every owners-only mode, each with the reason it is not an artefact", () => {
    const ownersOnly = MODES.filter((mode) => visitorGap(mode, EVERYTHING_BUILT)?.kind === "owners-only");
    expect([...ownersOnly].sort()).toEqual(Object.keys(OWNERS_ONLY).sort());
    for (const reason of Object.values(OWNERS_ONLY)) expect(reason.length).toBeGreaterThan(20);
  });
});

describe("what a visitor is told, mode by mode", () => {
  it("gives the article's structure away, which is the whole feature", () => {
    // The tree and the spine — all drawn from the payload the visitor already
    // holds, and none of it costs anything to serve. (This asked of Hierarchy
    // until it retired into Structure on 2026-09-29.)
    expect(visitorGap("structure", EVERYTHING_BUILT)).toBeNull();
    expect(visitorGap("structure", NOTHING_BUILT)).toBeNull();
  });

  /**
   * **The slice, in one assertion.** An artefact this piece has is not a gap at
   * all: the visitor opens the band and reads it. An artefact nobody built is
   * the one artefact sentence left.
   */
  it("gives away an artefact the piece has, and names the one it does not", () => {
    expect(visitorGap("glossary", EVERYTHING_BUILT)).toBeNull();
    expect(visitorGap("glossary", NOTHING_BUILT)).toEqual({
      kind: "not-built",
      noun: expect.any(String),
    });
  });

  /**
   * **`timeline` left this list on 2026-09-04**, and the paragraph that stood
   * here is worth keeping in outline because it explains what changed.
   *
   * It was owners-only *deliberately* rather than by falling through, and the
   * reason given was that there was no `PublicArtefacts` flag for a timeline —
   * so the honest sentence was *this belongs to whoever added the article*,
   * never *nobody has built one*, which we could not know from a payload that
   * carried no timeline either way. Greg had said making it public-readable
   * "could be a follow-up".
   *
   * The payload carries it now, so the flag exists and the honest sentence is
   * the artefact one. Timeline is asserted under the artefact sweep below
   * instead, with the glossary and the quotes.
   * docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 1.
   *
   * **`search` left the same day**, and it is the more interesting of the two
   * because it did *not* become an artefact mode. It is `available`: an article
   * nobody has searched is an empty panel rather than a boundary, which is the
   * call GPT Sol talked this plan into — *"No saved items yet is content inside
   * an accessible panel, not something preventing access."* So it is asserted
   * under the free sweep below, with `diagram`, and what stops a visitor
   * spending is the `SearchAccess` union rather than this table.
   * docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 4.
   */
  it("names the modes that spend as the owner's, whatever the flags say", () => {
    for (const mode of ["chat", "learn", "referee"] as const) {
      for (const flags of [NOTHING_BUILT, EVERYTHING_BUILT]) {
        expect(visitorGap(mode, flags)).toEqual({
          kind: "owners-only",
          feature: expect.any(String),
        });
      }
    }
  });

  /**
   * Referee by name, because it is the mode that was wrong and a sweep that
   * only forbids the mode id would go green on any other capitalised word.
   */
  it("calls referee Referee", () => {
    expect(visitorSentence(visitorGap("referee", EVERYTHING_BUILT) as VisitorGap)).toBe(
      ownersOnly("Referee"),
    );
  });

  /**
   * **Each mode reads its own flag and nobody else's.**
   *
   * Swept per artefact rather than asserted once: with only `X` built, the mode
   * for `X` must be free and every other artefact mode must say *nobody built
   * one*. A crossed wire fails on at least one row whichever pair was crossed.
   */
  it.each(["glossary", "quotes", "ideas"] as const)(
    "reads its own flag when only %s is built",
    (built) => {
      const flags = only(built);
      for (const mode of ["glossary", "quotes", "ideas"] as const) {
        expect(visitorGap(mode, flags)?.kind ?? null, `${mode} when only ${built} is built`).toBe(
          mode === built ? null : "not-built",
        );
      }
    },
  );

  it("does not let the tweets flag stand in for a mode's", () => {
    for (const mode of ["glossary", "quotes", "ideas"] as const) {
      expect(visitorGap(mode, only("tweets"))?.kind).toBe("not-built");
    }
  });

  /* **Summary stands open whatever is stored, the thread included.** Tweets
     was a mode with an artefact gate of its own from 2026-09-29 to 2026-10-03;
     the thread is Summary's Thread view now, and Summary's band says for
     itself, under its control, which of its two artefacts nobody has made
     (plan 261003l). A gate here would take the control away with it. */
  it("leaves Summary open to a visitor with or without a thread or a summary", () => {
    expect(visitorGap("summary", NOTHING_BUILT)).toBeNull();
    expect(visitorGap("summary", only("tweets"))).toBeNull();
    expect(visitorGap("summary", only("simpleSummary"))).toBeNull();
  });

  /**
   * **The tweet thread's sentence**, which a visitor's Summary band shows on
   * its Thread view when nobody wrote one.
   *
   * It was the page's own answer until 2026-09-29: `VisitorTweetsPage`
   * branched on the artefact key itself and took its sentence from
   * `notBuiltGap`, with no `tweetsGap` beside it — a policy function returning
   * a value TypeScript cannot narrow on would have been a second answer to a
   * question already decided (GPT Sol, 2026-08-28). `VisitorSummaryBand` does
   * the same again now (SummaryMode.tsx), having been `POLICY.tweets`'s in
   * between. tests/public-network-trace.test.tsx drives both branches on the band.
   */
  it("has a sentence for a thread nobody wrote", () => {
    expect(notBuiltGap("tweets")).toEqual({ kind: "not-built", noun: expect.any(String) });
    expect(visitorSentence(notBuiltGap("tweets"))).toContain("tweet thread");
  });

  /**
   * **`markedModes` excludes what a visitor can now have**, which is the
   * property slice 1b turned round.
   *
   * Before it, every mode but `toc` was marked and the only question was which
   * excuse to show. Now a marked button means the reader really cannot open the
   * band — and the sweep is written as a derivation from `MODES` rather than a
   * list, so an eleventh mode is covered whether or not whoever adds it
   * remembers.
   */
  it("marks only what a visitor cannot have, and derives that from MODES", () => {
    /* Nothing built: everything but the table of contents is marked, which is
       the old behaviour and still right for an article with no artefacts. */
    /* `outline` joins `hierarchy` as a mode a visitor always gets: like the
       table of contents it is drawn from the tree in the payload they already
       hold and reaches no artefact at all. docs/plans/260828aw-outline-mode.md.

       **And `summary` joined them on 2026-08-31.** It used to be gated on a
       `summary.json`; the generated ladder is gone and the panel draws the
       tree's own gists, so there is nothing left for a visitor to be missing.
       docs/plans/260831s-gist-only-summaries.md.

       `plain` is the fourth, and the least expensive of them: it reaches no
       artefact *and* renders no band — it is the article and nothing else, so
       there is nothing a visitor could be short of.
       docs/plans/plain-mode-and-the-way-out.md. */
    /* **Five since 2026-09-04.** `diagram` joined the four that cost nothing
       whatever has been built: its picture is drawn from the tree in the
       payload every reader already holds, which is the same bargain `outline`
       and `summary` make. It is unlike them in needing a component to enforce
       it — DiagramPanel.tsx § DiagramAccess — because the panel *can* buy, and
       the visitor arm is what stops it.
       docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 2. */
    /* **`search` joined this list on 2026-09-04.** Free in the sense this list
       means it — a visitor's band mounts no hook and issues no request — even
       though the runs on it cost the owner a model call each. What a visitor
       gets is the answers somebody already paid for, which is the same bargain
       `diagram` makes with the Sketch. */
    /* **`structure` joined on 2026-09-07**, on the plainest version of this
       bargain there is: its columns are an arrangement of the tree in the
       payload every reader already holds, mount no hook and issue no request.
       **And `outline` left the list on 2026-09-10**, by becoming Structure's
       narrow face rather than a mode — a list that was free on the terms above
       (it reads the arc from the payload and skips that rung without it) and is
       still free, under Structure's name.
       docs/plans/260910g-structure-mode-subsumes-outline.md. */
    const ALWAYS_FREE: Mode[] = [
      "plain",
      "structure",
      "summary",
      "diagram",
      "search",
      /* The tree's questions, the arc and the payload's ideas, beside the
         text: nothing a visitor can be short of (visitor.ts § POLICY). */
      "marginalia",
    ];
    expect([...markedModes(NOTHING_BUILT).keys()].sort()).toEqual(
      MODES.filter((m: Mode) => !ALWAYS_FREE.includes(m))
        .slice()
        .sort(),
    );
    /* Everything built: the artefact modes drop out, and what is left is
       the five that spend a model call. `timeline` was among them until
       2026-09-04 — it had no `PublicArtefacts` flag to drop out on, so it
       stayed marked however much had been built. It has one now, so it drops
       out here with the glossary and the quotes, and is asserted one-at-a-time
       below. docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 1.

       `referee` reached this list through `visitorGap`'s fail-closed
       fall-through until 2026-09-02, and this comment used to call that the
       arrangement working rather than an omission. It was both: the policy was
       right and the *sentence* was not, because the fall-through has only the
       mode id to name the button with. It has an `owners-only` row in the total
       `POLICY` record now, and there is no fall-through left to reach.
       docs/plans/260831an-referee-mode-for-peer-reviewers.md. */
    /* `debate` joined them on 2026-09-05 as the one entry expected to leave
       again, owners-only only until Stage 4 built the public projection its
       rows must not bypass. **It left on 2026-09-29** (plan 260929c stage 4,
       src/web/visitor.ts § POLICY.reception). What remains is exactly
       `OWNERS_ONLY` below, each with its reason. */
    /* `citations` joined on 2026-09-11, owners-only for Debate's reason, and
       `faq` on 2026-09-16 for the same one. **Both left on 2026-09-29** with
       `skim` below: a stored FAQ and a stored list ride the public
       payload now, each with its flag (plan 260929c stages 2 and 3,
       src/web/visitor.ts § POLICY.faq and § POLICY.citations). */
    /* `skim` joined on 2026-09-28, owners-only for the same reason, and
       **left on 2026-09-29** the way `timeline` did: a stored route is on the
       public payload now, with a `PublicArtefacts` flag to drop out on
       (SPIDERYARN-READING2-56, src/web/visitor.ts § POLICY.skim,
       docs/plans/260929c-a-visitor-sees-every-stored-mode-on-a-public-article.md). */
    /* `explanations` joined on 2026-10-28, owner only by decision: its
       artefact is never published (plan 261028c; `OWNERS_ONLY` above). */
    expect([...markedModes(EVERYTHING_BUILT).keys()].sort()).toEqual(
      ["chat", "referee", "learn", "explanations"].sort(),
    );
    /* And one at a time, so a mode reading the wrong flag shows up. Bibliography'
       and Reception's flags both open Sources since 2026-10-09. */
    const MODE_OF = { bibliography: "sources", reception: "sources" } as const;
    for (const built of ["glossary", "ideas", "quotes", "timeline", "skim", "faq", "bibliography", "reception"] as const) {
      const mode: Mode = built === "bibliography" || built === "reception" ? MODE_OF[built] : built;
      expect([...markedModes(only(built)).keys()], built).not.toContain(mode);
    }
  });

  /**
   * **Sources opens for a visitor with any one of its artefacts** — the
   * `any-artefact` policy, GPT Sol's F3 on plan 261009l. A shared article with
   * a Reception search and no bibliography opens Sources, whose
   * Bibliography then says there is no list (tests/reception-navigation.test.tsx);
   * one with nothing of the three is the one not-built gap, naming what is
   * missing, in the current product words rather than the retired storage
   * names (`citations` and `debate`).
   */
  it("opens Sources on any one of its artefacts, and names them when there is none", () => {
    const withFlags = (citations: boolean, reception: boolean): PublicArtefacts => ({
      ...NOTHING_BUILT,
      bibliography: citations,
      reception,
    });
    expect(visitorGap("sources", withFlags(true, false)), "citations only").toBeNull();
    /* `reception` is set by the search or by Claims' list alone (public-artefacts.ts § artefactsIn). */
    expect(visitorGap("sources", withFlags(false, true)), "reception or claims only").toBeNull();
    expect(visitorGap("sources", withFlags(true, true)), "mixed").toBeNull();
    expect(visitorGap("sources", withFlags(false, false))).toEqual({
      kind: "not-built",
      noun: "a Bibliography, a Reception search or a Claims list",
    });
    const sentence = visitorSentence(visitorGap("sources", withFlags(false, false)) as VisitorGap);
    expect(sentence).not.toMatch(/Citations|Debate|citations|debate/);
  });

  it("answers for every mode there is, and gives away only what it should", () => {
    for (const mode of MODES) {
      const gap = visitorGap(mode, EVERYTHING_BUILT);
      if (
        mode === "plain" ||
        /* Same tree, in columns or (Outline's) nested list, and it reaches no
           artefact that could be missing — so a visitor is short of nothing
           and there is no gap to report.
           docs/plans/260910g-structure-mode-subsumes-outline.md. */
        mode === "structure" ||
        /* Free on Structure's terms: what it draws is in the payload. */
        mode === "marginalia" ||
        mode === "glossary" ||
        mode === "summary" ||
        mode === "ideas" ||
        mode === "quotes" ||
        mode === "timeline" ||
        /* An artefact mode since 2026-09-29, like the timeline: the stored
           route rides on the payload (SPIDERYARN-READING2-56). */
        mode === "skim" ||
        /* And the FAQ and the Bibliography list, the same day, the same way
           (plan 260929c stages 2 and 3). */
        mode === "faq" ||
        /* And Citations and Debate the same day (plan 260929c stages 3 and
           4), which are Sources since 2026-10-09. */
        mode === "sources" ||
        /* Free since 2026-09-04: the picture is drawn from the tree in the
           payload, and the panel's visitor arm buys nothing.
           docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 2. */
        mode === "diagram" ||
        /* And the same day: the saved runs come in the payload, and the visitor
           arm of `SearchAccess` carries none of the four verbs.
           docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 4. */
        mode === "search"
      ) {
        expect(gap, mode).toBeNull();
      } else {
        expect(gap, mode).not.toBeNull();
      }
    }
    /* And each marked entry carries the sentence the band will show, so the
       bar's tooltip cannot drift away from it — the drift a browser pass found
       on 2026-08-28, when the two said the same fact a few words apart. */
    for (const [mode, sentence] of markedModes(NOTHING_BUILT)) {
      expect(sentence).toBe(visitorSentence(visitorGap(mode, NOTHING_BUILT) as VisitorGap));
    }
  });
});

describe("the sentences themselves", () => {
  /** One of each kind, so the sweeps below cover the whole union. */
  const ALL: VisitorGap[] = [
    visitorGap("glossary", NOTHING_BUILT) as VisitorGap,
    visitorGap("chat", NOTHING_BUILT) as VisitorGap,
  ];

  it("covers every kind the union has", () => {
    expect(new Set(ALL.map((g) => g.kind))).toEqual(new Set(["not-built", "owners-only"]));
  });

  it("says something different for each kind", () => {
    /* By kind rather than by member, because a missing tweet thread and a
       missing glossary are deliberately the same sentence about different
       nouns. */
    const byKind = new Map(ALL.map((g) => [g.kind, visitorSentence(g)]));
    expect(new Set(byKind.values()).size).toBe(byKind.size);
    for (const sentence of byKind.values()) {
      expect(sentence.length).toBeGreaterThan(20);
      /* No bracketed support code. These are not failures — nothing went wrong
         — and `kindOfMessage` would then be asked to classify a sentence with
         no `FailureKind`. src/messages.ts § A shared document. */
      expect(sentence).not.toMatch(/\[[a-z-]+\]/);
    }
  });

  /**
   * **Every artefact gets its own noun**, so the four sentences are about four
   * different things rather than one thing said four times.
   */
  it("names each artefact distinctly", () => {
    const nouns = (["tweets", "glossary", "quotes", "ideas"] as const).map(
      (what) => (notBuiltGap(what) as { noun: string }).noun,
    );
    expect(new Set(nouns).size).toBe(nouns.length);
  });

  /**
   * **Both kinds are fixed by an account, and there is no longer a third that
   * is not.**
   *
   * This test had three `false`s once, then one, and now none. Two went with
   * their union members in slice 1b; the last, `readers-own`, went on
   * 2026-09-08, because *a shared link carries the piece, never anybody's notes
   * about it* stopped being true on 2026-09-04 (260904c § Stage 3).
   *
   * **It is not vacuous now that the map answers `true` twice.** The values are
   * data rather than types, and the thing worth catching is somebody flipping
   * one: a `false` here withholds the sign-up offer from a signed-out visitor
   * at exactly the moment they have found the thing an account would give them
   * (PublicChrome.tsx § `offerAnAccount`). What the compiler covers instead is
   * a *new* kind, which cannot be added without deciding — visitor.ts §
   * `FIXED_BY_AN_ACCOUNT` says why the map was not collapsed to `return true`.
   */
  it("offers an account for every gap a visitor can meet", () => {
    expect(anAccountWouldHelp(visitorGap("glossary", NOTHING_BUILT) as VisitorGap)).toBe(true);
    expect(anAccountWouldHelp(visitorGap("chat", NOTHING_BUILT) as VisitorGap)).toBe(true);
  });
});

/**
 * **Which artefacts the payload turned out to have** — the derivation that
 * replaced a second request, to a public metadata endpoint, in the client —
 * and outlived it: that route was deleted on 2026-09-02.
 *
 * It is two lines of code and it is the hinge of the whole slice: everything
 * above takes `PublicArtefacts`, and this is where those five booleans now come
 * from. The one way to get it wrong is the one the empty case below pins.
 */
describe("what the payload says it has", () => {
  const BARE: PublicArticle = {
    meta: { slug: "a-piece", title: "A piece" },
    blocks: [],
    /* Absent, and that is the third state: this article has never been through the
       `assets` step, so the reader hot-links exactly as before. src/assets.ts. */
    assets: undefined,
    navLabelStatus: "ready",
    sharedBy: "public",
    comments: [],
    searches: [],
    tree: { version: "t", generator: "t", slug: "a-piece", rootId: "n0", nodes: {} },
  };

  it("reads a present key as yes and an absent one as no", () => {
    expect(artefactsIn(BARE)).toEqual({
      arc: false,
      tweets: false,
      glossary: false,
      ideas: false,
      quotes: false,
      timeline: false,
      sketch: false,
      skim: false,
      faq: false,
      simpleSummary: false,
      bibliography: false,
      reception: false,
    });
    expect(
      artefactsIn({
        ...BARE,
        glossary: { entries: [{ id: "t", name: "T", kind: "concept", aliases: [], blocks: [] }] },
      }),
    ).toMatchObject({ glossary: true, quotes: false });
    expect(
      artefactsIn({ ...BARE, simpleSummary: { levels: { brief: [{ text: "About.", ids: [] }], fuller: [] } } }),
    ).toMatchObject({ simpleSummary: true, faq: false });
  });

  /**
   * **An artefact that is empty is one that exists**, and this is the case a
   * truthiness or a length test collapses.
   *
   * `{entries: []}` would mean somebody ran the step and it found no terms — a
   * ready but empty artefact, which the panel says out loud rather than
   * claiming nobody has built one.
   *
   * **The fixture below is a state no article can be in.** All four builders
   * throw rather than write an empty result (src/glossary.ts § buildGlossary
   * and its three siblings), and no stored artefact is empty. So this test
   * pins behaviour that is insurance against those throws being relaxed, not
   * behaviour any reader reaches — said here because a test whose fixture the
   * pipeline forbids will otherwise read as proof that the state occurs.
   * docs/plans/260827ai-public-read-only-access.md § The state that cannot happen.
   */
  it("counts an empty artefact as built", () => {
    const empty: PublicArticle = { ...BARE, glossary: { entries: [] }, ideas: { ideas: [] } };
    expect(artefactsIn(empty)).toMatchObject({ glossary: true, ideas: true });
    /* And the gap that follows from it: nothing stands in the way, so the band
       opens and says the list is empty rather than that nobody built one. */
    expect(visitorGap("glossary", artefactsIn(empty))).toBeNull();
    expect(visitorGap("quotes", artefactsIn(empty))?.kind).toBe("not-built");
  });

  /**
   * **The lift carries the artefacts and nothing else.**
   *
   * `PublicArticle` extends `PublicArtefactSet`, so handing the whole payload
   * down would typecheck — and would leave the prose, the blocks and the tree
   * sitting there at runtime for the first `as` to reach. This is the same
   * construct-rather-than-spread rule the server DTOs follow.
   */
  it("lifts the artefacts out without the article coming with them", () => {
    const sourcesClaims = {
      claims: [
        {
          id: "spya-cdm2a4",
          blockId: "spya-bbbbbb",
          quote: "the measurement",
          statement: "A measurement has to carry its own meaning.",
        },
      ],
    };
    const full: PublicArticle = { ...BARE, glossary: { entries: [] }, sourcesClaims };
    expect(artefactsOf(full)).toEqual({ glossary: { entries: [] }, sourcesClaims });
    expect(artefactsOf(BARE)).toEqual({});
  });
});
