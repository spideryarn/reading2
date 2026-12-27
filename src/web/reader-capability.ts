/**
 * **What this reader may do with this article** — the capability seam.
 *
 * ## Why this is an object and not a boolean
 *
 * The first draft of docs/plans/260827ai-public-read-only-access.md said the reading
 * view would take a `readOnly` prop. GPT Sol went and read the reading view,
 * and returned the finding this file exists because of:
 *
 * > The difficulty is not passing a fetch function. Hooks cannot be
 * > conditionally skipped inside one component, so this needs component
 * > boundaries and a discriminated capability object.
 * > — GPT Sol, answer 8, 2026-08-28
 *
 * `Reader` mounts `useComments`, `useChatAnchors` and `useGlossaryRead`, and
 * each of them fetches an authenticated endpoint on mount. `if (readOnly)`
 * cannot stop a hook running: React forbids calling one conditionally. So a
 * boolean would have produced a page that renders correctly and fires a stream
 * of 401s behind it — and, worse, an ownerless request to every endpoint the
 * bands poll, which is exactly what the acceptance test for this slice forbids.
 *
 * The seam is therefore two components — `OwnedReader` and `VisitorArticle` in
 * App.tsx — and this union is what they hand down. **The point is that the
 * `visitor` member has no `comments` field to be empty:** there is nothing for a
 * later edit to accidentally read, because there is nothing there.
 *
 * ## What "visitor" means
 *
 * Anyone who does not own the document. Signed out, or signed in and reading
 * somebody else's — they get the same page, keyed on *is this mine* rather than
 * on *am I signed in*. That is Greg's rule and it is what makes the read-only
 * chrome one thing rather than two.
 */
import type { CitedWork, Comment, Crossref, Glossary, ThreadSummary } from "../types.js";
import type { SavedSearch } from "./useSearch.js";
import type { PublicArtefactSet, PublicArtefacts, PublicSharedBy } from "../public-types.js";
import type { GlossaryRead } from "./useGlossary.js";
import type { QuotesRead } from "./useQuotes.js";
import type { BibliographyRead } from "./useBibliography.js";
import type { QuizRead } from "./useQuiz.js";
import type { ChatAnchorsApi } from "./useChatAnchors.js";
import type { NewHere } from "./NewHereLine.js";
import type { ClientComment, CommentsApi } from "./useComments.js";
import type { UseArc } from "./useArc.js";
import type { ReadingTime } from "./useReadingTime.js";
import type { StructureArrival } from "./modes/structure/StructureArriving.js";

export type ReaderCapability =
  | {
      kind: "owner";
      /** Passages this reader has marked, and the verbs on them. `useComments`. */
      comments: CommentsApi;
      /** Which conversations are anchored where. `useChatAnchors`. */
      chatAnchors: ChatAnchorsApi;
      /** The "New here?" line, on a reader's first article. `useNewHere`. */
      newHere: NewHere;
      /** The opening glossary read, shared with the band. `useGlossaryRead`. */
      glossary: GlossaryRead;
      /**
       * The opening quotes read, shared with the band. `useQuotesRead`.
       *
       * Here for the reason `glossary` is: since 2026-09-08 the quotes are
       * marked in the prose in **every** mode, so the list is a standing
       * property of the article rather than something quotes mode fetches for
       * itself. A visitor's arrives in `artefacts.quotes` below, exactly as
       * their glossary does.
       */
      quotes: QuotesRead;
      /**
       * The opening citations read, shared with the band. `useBibliographyRead`.
       *
       * Here for the reason `quotes` is, one feature later: since 2026-09-16
       * the works the piece cites are marked in the prose in **every** mode
       * (SPIDERYARN-READING2-3M), so the list is a standing property of the
       * article rather than something Bibliography fetches for itself.
       *
       * **And there is no visitor arm for it**, which is the difference from
       * `glossary` and `quotes`. Since 260929c a visitor's *band* reads a
       * public projection of the list (src/web/visitor.ts), but the prose
       * marks and their card section stay owner-only: a visitor gets neither,
       * because this read is not on their arm. The card's owner-only parts
       * are gated by name as well (ProseHoverCard.tsx § `showInSpideryarn`).
       */
      bibliography: BibliographyRead;
      /**
       * The opening quiz read, shared with the band. `useQuizRead`.
       *
       * Here for the reason `quotes` is: since 2026-09-30 the quiz's questions
       * are drawn in the prose in **every** mode (SPIDERYARN-READING2-6V).
       * **No visitor arm**: the public payload carries no quiz and marking is
       * an owner's POST, so a visitor gets no questions by construction.
       */
      quiz: QuizRead;
      /**
       * **The cross-references the prose may draw**, or null — `useCrossrefs`,
       * docs/plans/260930f-cross-reference-links-between-blocks-with-a-rich-hover-preview.md.
       *
       * Null for none generated, still loading, failed, **or stale** (Sol F8):
       * the hook has already decided what is drawable, so nothing downstream
       * has a staleness flag to forget.
       *
       * The visitor arm has its own, off the public payload, since
       * 2026-10-01 (plan 261001b): Greg approved the defence edit.
       */
      crossrefs: readonly Crossref[] | null;
      /**
       * The arc, and whether one is being written right now. `useArc`.
       *
       * **Here rather than on `Article` because only an owner can cause one.**
       * Since 2026-08-29 the arc is not built by every ingest, so an article can
       * be opened without one — and the thing that asks for one is a POST, which
       * a visitor must never issue. So "the arc as the reader will see it" is an
       * owner-shaped answer, and the visitor arm below keeps taking its arc from
       * the payload alone.
       */
      arc: UseArc;
      /**
       * **What the Structure band says while the real structure is on its
       * way**, or null when the tree is not a stand-in waiting to be replaced —
       * `useLateStructure`, with the owner's **Build it** inside it.
       * docs/plans/261005j-open-the-article-before-structure-and-swap-the-real-tree-in-live.md.
       *
       * **Here because the button starts a job**, the arc's reason one entry
       * up: the band is shared with visitors, so the press has to arrive as
       * something only an owner is handed. A visitor's line is worked out from
       * the payload instead and has no button in it
       * (modes/structure/StructureArriving.tsx § `visitorArrival`).
       */
      structureArrival: StructureArrival | null;
      /**
       * **Where this reader has spent time in the piece** — `useReadingTime`,
       * docs/plans/260916c-show-where-you-have-spent-time-reading-in-the-spine-and-gutter.md.
       *
       * **No visitor arm, and that is the enforcement.** It is a record of the
       * owner's own reading: a visitor must neither add to it nor see it, so the
       * hook that reads and writes it is only ever called for an owner, and a
       * visitor's `Reader` has nothing to draw it from.
       */
      readingTime: ReadingTime;
    }
  | {
      kind: "visitor";
      /**
       * **The owner's comments, read-only** — since 2026-09-04.
       *
       * The paragraph below is about artefacts and applies word for word here:
       * this is *data rather than a loader*. The owner's arm carries a
       * `CommentsApi` — a status, an error, and the verbs to add, edit, deepen
       * and delete — because theirs is a request in flight over a table they
       * can write to. A visitor's comments arrived inside the page's own
       * payload and they may do exactly one thing with them, which is read
       * them, so what they get is an array.
       *
       * **The absence of the verbs is the enforcement**, not a `readOnly` flag
       * beside them: there is no `create` here for a later edit to reach, in
       * the same way there was no `comments` field at all before this.
       * docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 3.
       */
      comments: Comment[];
      /**
       * **The owner's saved searches, read-only** — since 2026-09-04, and the
       * paragraph above applies to these word for word.
       *
       * The owner's arm has no counterpart, because on their side the searches
       * are a `SearchApi` fetched inside the band itself (`useSearch`) rather
       * than something `Reader` holds. That asymmetry is the same one
       * `artefacts` has and it is the right way round: a fetch belongs to the
       * component that can afford to make it.
       *
       * Greg, 2026-09-04 — *"Only owner can create new searches. Everyone else
       * can see the ones they have already created."*
       * docs/plans/260904c-more-modes-on-a-shared-link.md § Stage 4.
       */
      searches: SavedSearch[];
      /**
       * **The cross-references the prose may draw**, or null — since
       * 2026-10-01 (plan 261001b, SPIDERYARN-READING2-5Z). Data, like
       * `comments`: the public DTO sends them only when fresh, by the owner's
       * own `isStale`, so this is already the drawable answer the owner's
       * `useCrossrefs` gives, and nothing downstream has a staleness flag to
       * forget.
       */
      crossrefs: readonly Crossref[] | null;
      /**
       * **The artefacts this piece has, as data rather than as a loader.**
       *
       * This is what slice 1b added, and the shape is the point. The owner's
       * arm above carries three *hooks' results* — a `CommentsApi`, a
       * `ChatAnchorsApi`, a `GlossaryRead`, each of which has a status, an
       * error and a set of verbs, because each of them is a request in flight.
       * A visitor's glossary is none of those things: it arrived inside the
       * page's own payload, so there is nothing to be loading, nothing to have
       * failed, and nothing to ask for.
       *
       * GPT Sol's design for this slice specified a four-state
       * `PublicArtefactRead<T>` — loading, ready, not-generated, unavailable —
       * because it also specified four sibling endpoints. Greg's decision that
       * there are none takes all four states with it: **an artefact that exists
       * is a key that is present.** src/public-types.ts § PublicArtefactSet.
       *
       * Which is also why this is not `GlossaryRead` with its fields left null.
       * The rule this file exists to keep is one member up: the visitor arm has
       * no `comments` field to be empty, so there is nothing for a later edit
       * to read. A nulled-out owner shape would have put that back.
       */
      artefacts: PublicArtefactSet;
      /**
       * The same fact as five booleans, derived once at the seam.
       *
       * The marked modes and the visitor's metadata page both ask *does this
       * piece have one* rather than *give me the list*, and they ask it about
       * `arc` too, which is not in the set above because it has ridden inside
       * the article payload since slice 1a. Derived rather than fetched:
       * a public metadata endpoint used to answer this; the second request went
       * in slice 1b and the endpoint itself on 2026-09-02.
       * public-artefacts.ts.
       *
       * **Not nullable any more.** It was `PublicArtefacts | null`, where
       * `null` meant that second request had failed — which is the state slice
       * 1b deleted along with the request. visitor.ts § VisitorGap.
       */
      available: PublicArtefacts;
      /**
       * **Whether there is a session — the one question the chrome asks that is
       * not "is this mine".**
       *
       * Everything else about this page keys on ownership, deliberately: a
       * signed-in reader on somebody else's shared document sees exactly what a
       * stranger sees, and that is the whole rule. The **call to action** is the
       * exception, and a browser pass found it, 2026-08-28: *"Make a free
       * account"* was being offered to somebody who already had one. Not wrong
       * — that reader genuinely cannot do more with this article — but it reads
       * as a page that has not noticed them.
       *
       * So the reason is shown to everybody and the offer only to somebody who
       * could take it up.
       */
      signedIn: boolean;
      /**
       * **Whether we could confirm that session** — and it is on the chrome,
       * not on what may be done.
       *
       * `GET /api/article/:slug` answered 401 (after `apiFetch` spent its one
       * refresh and one retry) while the public route answered 200, so this
       * reader is being served the shared article and told why it went
       * read-only. A 401 says nothing about the public entitlement, and the two
       * are kept independent on purpose — finding C3,
       * docs/plans/260902j-public-read-only-access-audit-and-improvements.md.
       *
       * **It grants and withholds nothing.** A visitor is a visitor whichever
       * way this reads: the owner-only hooks live inside `OwnedReader` and are
       * unreachable rather than skipped, exactly as they are for a stranger. So
       * it belongs beside `signedIn` — the other field here that only the
       * wording depends on — rather than beside `artefacts`.
       */
      sessionUnconfirmed: boolean;
      /**
       * **Which way in**: the article is public, or the address carried the
       * key of its private link (plan 261005e). Beside the two above because
       * only the wording depends on it: the notice under the masthead and the
       * chip's hover. It grants and withholds nothing.
       */
      sharedBy: PublicSharedBy;
    };

/**
 * The empty lists a visitor's reading view draws from.
 *
 * **Module constants, not `[]` written at the call site**, and that is a
 * performance fact rather than tidiness. `Reader` memoises the comment anchors,
 * the chat marks and the term patterns on these arrays by identity, and a fresh
 * `[]` every render would invalidate every one of those memos on every render —
 * including the article-wide re-annotation, which is O(blocks × marks) and is
 * the one job on this page big enough to be felt. The same reasoning as the
 * memos in TableView.tsx.
 *
 * Typed rather than left as bare `[]` so that the compiler still checks what
 * `Reader` does with them — an untyped empty array is assignable to anything,
 * which is precisely the property that would let a wrong one through.
 */
export const NO_COMMENTS: ClientComment[] = [];
export const NO_THREADS: ThreadSummary[] = [];
export const NO_TERMS: Glossary["entries"] = [];
/* The same constant for the same reason, one artefact later: `citeSelections`
   in Reader.tsx memoises on it by identity, and an article with no citations —
   still the ordinary case — must not hand that memo a fresh array on every
   render. There is no visitor arm to share it with: a visitor has no citations
   at all (see `bibliography` on the owner arm above). */
export const NO_WORKS: CitedWork[] = [];

/**
 * The same module constant for the same reason, and it is never rendered: only
 * `VisitorSearchBand` reads `searches`, and it is mounted only for a visitor.
 * It exists so that the line resolving the capability has an honest value for
 * *the question does not arise* rather than an `as` or a `null` every reader
 * downstream would have to test.
 */
export const NO_SEARCHES: SavedSearch[] = [];

/**
 * The artefact flags an owner is handed, and nothing reads them.
 *
 * `visitorGap` and `markedModes` take a non-optional `PublicArtefacts` since
 * slice 1b — there is no second request to have failed, so there is no `null`
 * to mean *we could not check*. The owner's path never asks either function
 * anything: every gate in `Reader` tests `owner` first. This is what the
 * compiler is given so that the absence of a question does not need an absent
 * answer. src/web/visitor.ts.
 */
export const OWNER_HAS_EVERYTHING: PublicArtefacts = {
  arc: true,
  thread: true,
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
