/**
 * **The read-only chrome**: what a visitor sees instead of the controls they do
 * not have, and the one action that is available across the boundary.
 *
 * Every sentence here comes from src/messages.ts and every decision about
 * *which* sentence comes from visitor.ts. This file is the drawing.
 *
 * ## Two rules from the research, and they pull in opposite directions
 *
 * **Say it out loud.** Only Google Docs uses a literal, persistent, non-dismissible
 * read-only label — *"View only"*. Notion and Craft communicate read-only-ness
 * by what is *missing* from the chrome, which is no use to a stranger who has
 * never seen the editable version and has no baseline to notice an absence. So
 * there is a label, it is a statement rather than a notification, and there is
 * no way to close it.
 *
 * **The reason must not live only in a tooltip.** NN/G: *"Important information
 * should always be on the screen; therefore, tooltips shouldn't be essential for
 * the tasks users need to accomplish."* Worse for a marked control specifically:
 * a hover tooltip is unreachable by touch and by keyboard, so on a phone a
 * dimmed button with its explanation in a `title` is a dead thing with no
 * explanation at all. For a signed-in reader meeting *not built yet* a tooltip
 * is a supplement to something they already understand; for a stranger meeting
 * *not yours yet* it is the entire message.
 * docs/research/260828a-public-access-how-others-do-it.md § 2.
 *
 * So a marked mode here is still **pressable**, and pressing it opens a band
 * carrying the sentence in visible text. That is what makes the reason
 * reachable by touch, by keyboard and by a screen reader — the three routes a
 * tooltip closes off — and it beats a dimmed control that answers a press with
 * nothing.
 *
 * ## Where the sign-up line goes
 *
 * Beside the specific thing the visitor has just found they could not do, and
 * nowhere else. Not a banner across the top, which the eye stops seeing. The
 * ask is *"make a free account"* rather than *"unlock this page"*: the New York
 * Times' own reported figure is that free registration lifted paid conversion by
 * more than 40%, ahead of any change to the meter, and Substack pitches the
 * ongoing free thing rather than the one document.
 *
 * And it is **withheld** where an account would not in fact help —
 * `anAccountWouldHelp` in visitor.ts. An offer that would not have worked is
 * worse than no offer.
 */
import { useState } from "react";
import { ExternalLink, Lock } from "lucide-react";

import {
  BANNER_SOURCE,
  BANNER_SOURCE_GUESS_CANONICAL,
  BANNER_SOURCE_GUESS_MATCHING,
  BANNER_TAKEDOWN_AFTER,
  BANNER_TAKEDOWN_BEFORE,
  BANNER_TAKEDOWN_LINK,
  BANNER_TRAINING,
  BANNER_TRAINING_LINK,
  CONTINUE_SIGNED_OUT,
  MAKE_AN_ACCOUNT,
  NOT_SHARED,
  PRIVATE_COPY_ADD,
  PRIVATE_COPY_COST,
  PRIVATE_COPY_HELD,
  PRIVATE_COPY_OPEN,
  PRIVATE_COPY_WHY,
  REAUTH_REQUIRED,
  REAUTH_REQUIRED_HEADING,
  SESSION_UNCONFIRMED,
  SESSION_UNCONFIRMED_CHIP,
  SHARED_BY_PRIVATE_LINK,
  SHARED_WITH_YOU,
  SIGN_IN_AGAIN,
  VIEW_ONLY,
} from "../messages.js";
import { FeedbackTrigger } from "./FeedbackButton.js";
import { HomeLogo } from "./HomeLogo.js";
import { Link } from "./Link.js";
import { ModeSurface } from "./ModeSurface.js";
import { pageTitle, useDocumentTitle } from "./page-title.js";
import { useRenderCount } from "./perf.js";
import { addressParts, GuessedSourceLink } from "./Masthead.js";
import { type ShelfLookup, useShelfEntry } from "./link-facts.js";
import { markOwnCopy } from "./own-copy-intent.js";
import { addHref, LOGIN_HREF, PRIVACY_HREF, readHref, TAKEDOWN_HREF } from "./router.js";
import type { PublicSharedBy } from "../public-types.js";
import { CONTACT_EMAIL } from "../site-text.js";
import type { SourceGuess } from "../types.js";
import { anAccountWouldHelp, visitorSentence, type VisitorGap } from "./visitor.js";

/**
 * The label, in the sticky controls bar, rather than something you see only on
 * arrival and scroll past.
 *
 * **It used to say "on screen at every scroll position", and that stopped being
 * true on 2026-09-07** for the reader this chip is *for*. The bar leaves while
 * you read at every width now
 * (docs/plans/260907b-the-top-bar-leaves-while-you-read-at-every-width.md), and
 * a visitor is the one reader who always has a bar in a band mode —
 * `showBar` in Reader.tsx is true for a non-owner precisely so this chip is
 * drawn (an owner has one only for the headings breadcrumb, since 2026-10-02). Until 2026-09-08 `shell.css`'s guard then pinned that bar in every
 * band mode, which is how the older claim survived; narrowing the guard to a
 * covering band (docs/plans/260908e-…) let it hide, so the chip now comes and
 * goes with the bar it sits in. Scrolling up brings both back, which is the
 * whole design of that switch.
 *
 * `.mode` is the bar's class for a word that states rather than acts — it was
 * what "reading"/"outline" and the mode name were drawn with, so this read as
 * one more fact about the page rather than a new kind of thing. Those went on
 * 2026-09-05 (App.tsx § the controls bar) and this chip is now the class's only
 * consumer, which is why shell.css § `.mode` says so: nothing is left to
 * quietly change the shape from underneath it.
 */
export function ViewOnlyChip({
  sessionUnconfirmed,
  sharedBy,
}: {
  sessionUnconfirmed: boolean;
  /** Which way in, so the hover does not say "shared publicly" over a private link. */
  sharedBy: PublicSharedBy;
}) {
  return (
    <span
      className="mode on"
      data-tip={sessionUnconfirmed ? SESSION_UNCONFIRMED : sharedSentence(sharedBy)}
    >
      <Lock size={11} className="tw:mr-1 tw:inline tw:align-[-1px]" />
      {VIEW_ONLY}
      {/* **The half of the unconfirmed-session state that has to survive a
          narrow window.** `SharedNotice` below carries the sentence and the
          action, and it is hidden when a mode band covers the article
          (narrow-window.css § a band with no room) — while that band covers,
          this chip is the only thing left saying why the page has
          gone read-only, and *the action is not reachable at all*. That is a
          stated trade-off rather than an oversight: closing the band brings the
          notice and its button straight back, and the alternative — a third
          piece of chrome that survives the band — is the collision the split
          between these two components exists to avoid.

          Visible text rather than only the `data-tip`, for the reason this file's
          header gives at length: a tooltip is unreachable by touch and by
          keyboard, which is most of the readers who will see this width. */}
      {sessionUnconfirmed && (
        <span className="tw:text-ink-faint"> · {SESSION_UNCONFIRMED_CHIP}</span>
      )}
    </span>
  );
}

/**
 * The fuller statement, under the masthead, where a visitor's eye already is on
 * arrival.
 *
 * Not dismissible and not a toast: it is what this page *is*, and a control to
 * make it go away would say otherwise.
 *
 * **And since 2026-10-02 it is the banner Greg asked for on every
 * public-readable article** — where the piece came from, that its author can
 * have it taken down with one email, and that nobody trains a model on it.
 * docs/plans/261002g-a-banner-on-every-public-readable-article.md. Those lines
 * are pointers rather than policy: each links to the page that owns the
 * promise (src/messages.ts § `BANNER_SOURCE`).
 *
 * **The source repeats the masthead's origin line, on purpose.** Moving it
 * here instead would have broken the sharing page's promise that the address
 * sits directly under the title, and the masthead is the owner's view as much
 * as the visitor's (GPT Sol, plan review P1-4). The banner is where the three
 * facts are read together; the origin line is the article's identity.
 */
export function SharedNotice({
  signedIn,
  sessionUnconfirmed,
  sharedBy,
  source,
  copyFrom,
}: {
  signedIn: boolean;
  /**
   * **How this visitor was let in**, as the server said it
   * (`PublicArticle.sharedBy`). `"link"` leads with the private-link line in
   * place of the public one; the three banner lines below are the same for
   * both. Required, so a caller cannot draw *shared publicly* over a private
   * link by leaving it out. Plan 261005e.
   */
  sharedBy: PublicSharedBy;
  /**
   * **Where the piece came from**, or absent to draw no source line at all —
   * which is what the visitor's details page passes, because its own
   * `SourceRow` prints the address two lines above (PublicPages.tsx).
   *
   * `url` is the published address (`PublicMeta.url` through `webSource`);
   * `guess` is a shared upload's found guess (`PublicArticle.sourceGuess`,
   * re-dressed by access.ts), read only when there is no `url`.
   */
  source?: { url: string | null; guess: SourceGuess | undefined };
  /**
   * **The address a private copy would be added from**, or null for none —
   * `webSource(meta)`, the published address and never a guessed one.
   * Required, unlike `source`, because the details page draws its own source
   * row but still needs the offer. See `privateCopyOffer`.
   */
  copyFrom: string | null;
  /**
   * **The owned route answered 401 and the public one answered 200.**
   *
   * Which is to say: this reader's browser still holds a session, we could not
   * get the server to agree it is anybody's, and the article is world-readable
   * regardless. The two facts are independent, so the second one is honoured —
   * the piece stays on screen — and the first is *said*, which is the whole of
   * finding C3. The action is below.
   */
  sessionUnconfirmed: boolean;
}) {
  return (
    /* **`shared-notice` is a hook for one rule and not styling.** In the reading
       view this box sits between the masthead and the controls bar. With a
       covering band `[data-band-covers] .reader.band-covers .masthead` is
       `display: none` — the band goes full width and the article's identity
       goes with it (narrow-window.css § a band with no room). Without the same rule here
       the notice became the first element on the page, at `y: 0`, underneath
       the fixed corner logo: measured 2026-08-29 at 820px, logo `(0,0,136,44)`
       against notice `(32,0,768,66)`, both illegible where they crossed.

       Hiding it is right rather than expedient. This is the half of the
       statement that belongs *with the title*, and the title is gone; the half
       that has to survive is the `ViewOnlyChip` in the controls bar, which is
       sticky and stays. That split is why there are two of these at all. */
    <div className="shared-notice tw:mx-auto tw:mb-4 tw:max-w-3xl tw:rounded-md tw:border tw:border-rule tw:bg-surface-raised tw:px-4 tw:py-3 tw:font-sans tw:text-sm tw:text-ink-faint">
      <p className="tw:m-0">{sharedSentence(sharedBy)}</p>
      {source && <BannerSource url={source.url} guess={source.guess} />}
      <p className="tw:mt-2 tw:mb-0">
        {BANNER_TAKEDOWN_BEFORE}{" "}
        <a href={`mailto:${CONTACT_EMAIL}`} className={BANNER_LINK}>
          {CONTACT_EMAIL}
        </a>{" "}
        {BANNER_TAKEDOWN_AFTER}{" "}
        <Link href={TAKEDOWN_HREF} className={BANNER_LINK}>
          {BANNER_TAKEDOWN_LINK}
        </Link>
      </p>
      <p className="tw:mt-1 tw:mb-0">
        {BANNER_TRAINING}{" "}
        <Link href={PRIVACY_HREF} className={BANNER_LINK}>
          {BANNER_TRAINING_LINK}
        </Link>
        .
      </p>
      {/* **Beside the statement, not instead of it.** Both sentences are true,
          and the reader arrived for the article rather than for news about
          their session — so the piece is described first and the session
          second. `signedIn` is `true` in this state by construction (the owned
          route is only asked when there is a session), so the `SignUp` block
          below stays hidden: nobody is offered an account they are holding. */}
      {sessionUnconfirmed && (
        <p className="tw:mt-2 tw:mb-0">
          {SESSION_UNCONFIRMED}{" "}
          <ClearDeadSessionButton label={CONTINUE_SIGNED_OUT} />
        </p>
      )}
      {/* **What an account actually gets them**, and it is not this article.
          The offer used to promise chat, a glossary and a shelf entry *for this
          piece* — none of which an account provides until stage 3 lets a second
          reader hold the same document. GPT Sol, 2026-08-28. */}
      {!signedIn && <SignUp reason="to read your own articles this way" />}
      <PrivateCopy
        signedIn={signedIn}
        sessionUnconfirmed={sessionUnconfirmed}
        sharedBy={sharedBy}
        copyFrom={copyFrom}
      />
    </div>
  );
}

export type PrivateCopyOffer = { kind: "add"; href: string } | { kind: "open"; href: string };

/** What decides the offer, bar the shelf. The banner and the visitor's band both take it. */
export interface PrivateCopyFacts {
  signedIn: boolean;
  sessionUnconfirmed: boolean;
  sharedBy: PublicSharedBy;
  copyFrom: string | null;
}

/**
 * **Whether a visitor is offered their own private copy, and where the press
 * goes** — option B of plan 261006k, which Greg chose (2026-10-06). Pure, so
 * the rule reads and tests without a session:
 * docs/plans/261007m-a-private-copy-of-a-public-article-on-your-own-shelf.md.
 *
 * Offered only to a reader who could add it: signed in, with the session
 * confirmed, on an article reached as **public** (a private link is a door the
 * owner handed to somebody, not an invitation to copy) and carrying its
 * published address. Never built from a shared upload's guessed source.
 *
 * **A reader who already holds an article at this address is sent to it.** The
 * server would not charge them anyway — a plain add of an address already on
 * the shelf answers `{ article, repeat: true }` and reserves nothing (plan
 * 261007k) — so this is the shorter way to the same place, and it keeps the
 * offer from telling them it uses an article when it would not.
 */
export function privateCopyOffer({
  shelf,
  ...facts
}: PrivateCopyFacts & { shelf: ShelfLookup }): PrivateCopyOffer | null {
  const from = copyableFrom(facts);
  if (from === null) return null;
  switch (shelf.kind) {
    /* **Nothing while the shelf is being asked**, rather than *Add* and then a
       flip to *Open your copy* a few seconds later, which invites a press on
       the wrong one (browser check, plan 261007m). */
    case "asking":
      return null;
    case "held":
      return { kind: "open", href: readHref(shelf.entry.slug, "", "article") };
    case "absent":
      return { kind: "add", href: addHref(from) };
    default: {
      const unreachable: never = shelf;
      return unreachable;
    }
  }
}

/** The address a copy may be made from, or null when this reader is offered none. */
function copyableFrom({ signedIn, sessionUnconfirmed, sharedBy, copyFrom }: PrivateCopyFacts): string | null {
  if (!signedIn || sessionUnconfirmed || sharedBy !== "public") return null;
  return copyFrom;
}

/**
 * The offer, drawn. The shelf is asked only when there is something to offer:
 * `useShelfEntry(null)` asks nothing, so a signed-out visitor makes no request.
 * If the shelf cannot be read, the add is shown, which is safe because the
 * server makes a repeat free and the cost line is conditional.
 *
 * Exported for the visitor's search panel, the third place it is drawn
 * (SearchPanel.tsx).
 */
export function PrivateCopy({
  className = "tw:mt-2 tw:mb-0",
  ...props
}: PrivateCopyFacts & {
  /** The line's spacing: the banner's by default; the search panel passes its own. */
  className?: string;
}) {
  const shelf = useShelfEntry(copyableFrom(props));
  const offer = privateCopyOffer({ ...props, shelf });
  if (offer === null) return null;
  if (offer.kind === "open") {
    return (
      <p data-private-copy="open" className={className}>
        {PRIVATE_COPY_HELD}{" "}
        <Link href={offer.href} className={BANNER_LINK}>
          {PRIVATE_COPY_OPEN}
        </Link>
      </p>
    );
  }
  const from = copyableFrom(props);
  return (
    <p data-private-copy="add" className={className}>
      {PRIVATE_COPY_WHY}{" "}
      <Link
        href={offer.href}
        className={BANNER_LINK}
        /* **The press is the reader choosing their own copy**, so the add page
           does not ask them whether they would rather read this public one
           (plan 261009j, own-copy-intent.ts). Only a plain click, the one
           `Link` keeps in this tab: a ⌘-click opens a tab the mark cannot
           reach, and would leave it to answer a later paste. */
        onClick={(event) => {
          if (from === null || event.button !== 0) return;
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          markOwnCopy(from);
        }}
      >
        {PRIVATE_COPY_ADD}
      </Link>
      . {PRIVATE_COPY_COST}
    </p>
  );
}

/**
 * The notice's first line and the chip's hover: which of the two ways in this
 * is. One function, so the box and the bar cannot say different things.
 */
function sharedSentence(sharedBy: PublicSharedBy): string {
  switch (sharedBy) {
    case "public":
      return SHARED_WITH_YOU;
    case "link":
      return SHARED_BY_PRIVATE_LINK;
    default: {
      const unreachable: never = sharedBy;
      return unreachable;
    }
  }
}

/** The banner's links: the house link colour, underlined on hover, as /privacy draws them. */
const BANNER_LINK = "tw:text-highlight-text tw:no-underline tw:hover:underline";

/**
 * **The banner's source line** — the published address when there is one, a
 * shared upload's found guess when there is not, and nothing otherwise.
 *
 * Drawn with the origin line's own classes and `addressParts`, so the host is
 * the part that survives a narrow window here too (shell.css § `.origin`).
 * Nothing is said when there is neither: a visitor's absent address may be one
 * the policy withheld rather than an upload, so *"uploaded"* is not ours to say
 * (Masthead.tsx § `OriginLine`).
 */
function BannerSource({ url, guess }: { url: string | null; guess: SourceGuess | undefined }) {
  if (url !== null) {
    const parts = addressParts(url);
    return (
      <p className="origin origin-with-guess tw:mt-2">
        <span>{BANNER_SOURCE}</span>
        <a href={url} target="_blank" rel="noreferrer noopener" className="origin-link">
          <ExternalLink size={13} strokeWidth={1.75} className="origin-icon" />
          {/* Words rather than the value when it will not parse — the raw
              string is never printed (Masthead.tsx § `addressParts`). */}
          <span className="origin-host">{parts ? parts.host : "View the original"}</span>
          {parts && <span className="origin-path">{parts.rest}</span>}
        </a>
      </p>
    );
  }
  if (guess?.status !== "found") return null;
  return (
    <p className="origin origin-with-guess tw:mt-2">
      <span>
        {guess.kind === "canonical" ? BANNER_SOURCE_GUESS_CANONICAL : BANNER_SOURCE_GUESS_MATCHING}
      </span>
      <GuessedSourceLink guess={guess} className="origin-link origin-guess" viewer="visitor" />
    </p>
  );
}

/**
 * The band a marked mode opens.
 *
 * Deliberately shaped like the panels it stands in for — the same `ModeSurface`
 * shell, same width, same place — so pressing Glossary moves the layout exactly
 * as it would for a reader who has one. A mode that answered a press by doing
 * nothing at all would read as broken.
 *
 * **No `feature` prop, and that is the whole of the difference.** This is the
 * one band with no hook class: the surface writes a bare `mode-band` when
 * `feature` is omitted, rather than the `"mode-band "` with a trailing space
 * that an unguarded template would produce. There is no header row either — the
 * band is one Tailwind box and the sentence inside it.
 *
 * It is selected inside `Reader`'s `band()` and therefore sits under the same
 * `ModeBoundary` as the real component it replaces. That placement matters: a
 * visitor sentence is still a mode band, and a failure drawing it must leave
 * the shared article readable too.
 */
export function VisitorBand({ gap, copy }: { gap: VisitorGap; copy: PrivateCopyFacts }) {
  useRenderCount("VisitorBand");
  return (
    <ModeSurface label="Not available on a shared link">
      <div className="tw:flex tw:flex-1 tw:flex-col tw:justify-center tw:gap-3 tw:px-4 tw:py-6 tw:text-sm tw:text-ink-faint">
        <p className="tw:m-0 tw:text-ink">{visitorSentence(gap)}</p>
        {offerAnAccount(gap, copy.signedIn) && <SignUp reason="to read your own articles this way" />}
        {/* **The way out, at the dead end itself** — where plan 261006k drew
            it, and the one place it is still on screen when a covering band
            has hidden the banner above the article (narrow-window.css § a band
            with no room). GPT Sol, plan review F3. */}
        <PrivateCopy {...copy} />
      </div>
    </ModeSurface>
  );
}

/**
 * The same sentence, for the place that is not a mode band: the thread's page (until 2026-09-29, when it became a mode).
 *
 * It served two until 2026-09-04, the other being the drawer where the owner's
 * comments would be. A shared link carries those comments now, so there is no
 * gap there to describe, and the `readers-own` variant this drew for it was
 * deleted on 2026-09-08 (visitor.ts § `FIXED_BY_AN_ACCOUNT`).
 */
export function VisitorNotice({ gap, signedIn }: { gap: VisitorGap; signedIn: boolean }) {
  return (
    <div className="tw:flex tw:flex-col tw:gap-3 tw:px-1 tw:py-4 tw:font-sans tw:text-sm tw:text-ink-faint">
      <p className="tw:m-0 tw:text-ink">{visitorSentence(gap)}</p>
      {offerAnAccount(gap, signedIn) && <SignUp reason="to read your own articles this way" />}
    </div>
  );
}

/**
 * **Whether to put the offer in front of this particular reader**, which is two
 * questions and not one.
 *
 * `anAccountWouldHelp` asks whether an account is the fix *for this gap*. Today
 * it always is — the two kinds that it was not for are both gone, one with
 * slice 1b and one on 2026-09-08 — so the branch that still decides something
 * here is the second: whether the reader has an account already. Both have to
 * be true, and they fail for different reasons — the first would be a promise
 * we break, the second an offer of something they are holding.
 *
 * The first is kept rather than dropped for the reason visitor.ts §
 * `FIXED_BY_AN_ACCOUNT` gives: a gap kind an account cannot fix is a thing that
 * can come back, and 260904c names the flag that would bring one.
 *
 * Note what is NOT gated on `signedIn`: the sentence. The reason a control is
 * unavailable is shown to everybody, because it is a fact about the page rather
 * than a pitch. Only the ask is conditional.
 */
function offerAnAccount(gap: VisitorGap, signedIn: boolean): boolean {
  return !signedIn && anAccountWouldHelp(gap);
}

/**
 * The ask.
 *
 * `reason` is the half that makes it specific — *"Make a free account to ask
 * this article questions"* rather than a standing pitch. It is rendered as
 * visible text beside the link and not as its `title`, for the same reason
 * every other explanation on this page is.
 */
export function SignUp({ reason }: { reason: string }) {
  return (
    <p className="tw:m-0">
      <Link href={LOGIN_HREF} className="tw:font-medium tw:text-highlight-text">
        {MAKE_AN_ACCOUNT}
      </Link>{" "}
      {reason}.
    </p>
  );
}

/**
 * **Drop the session this browser is holding, and come back to this address.**
 *
 * The whole action, and it is the same two lines behind both labels — which is
 * why there is one component and a `label` prop rather than two buttons.
 *
 *  - **`scope: "local"`.** Checked against the installed `@supabase/auth-js`
 *    (2.112.4): it removes the stored session even when the revocation call
 *    answers 401, 403 or 404, which is precisely the case we are in. A global
 *    sign-out would also be wrong on the merits — we do not know that anything
 *    is wrong with the *account*, only that this tab cannot prove who it is.
 *  - **The `catch`, and the reload outside it.** A dead session is exactly the
 *    case where a network call may fail, and a throw here would leave the
 *    reader pressing a button that does nothing. The reload is the part that
 *    has to happen; the sign-out is the part that makes it land somewhere new.
 *  - **A reload rather than a re-render**, for `AccountSection`'s reason: it is
 *    the one thing guaranteed to abort every in-flight fetch and drop every
 *    piece of state React is still holding for a reader who has gone.
 *  - **A dynamic import**, so this file's module graph does not reach the
 *    Supabase client. `App.tsx` has already loaded it by the time anybody can
 *    press this, so it costs nothing at run time; what it buys is that
 *    `PublicChrome` can still be rendered on its own by a test — or by anything
 *    else on the visitor path — without a configured project URL.
 *
 * **What it deliberately is not** is an automatic sign-out. A 401 after one
 * refresh is not proof the session is gone (src/web/lib/api.ts says so at the
 * point where it stops retrying), so this is the reader's press or nothing.
 */
function ClearDeadSessionButton({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const { supabase } = await import("./lib/supabase.js");
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      /* Offline, or the auth host is unreachable. The stored session may well
         still be there, and that is survivable: the reload re-asks both routes
         and the reader lands on whichever of these two states is true then. */
    }
    location.reload();
  };
  return (
    <button
      type="button"
      onClick={() => void go()}
      disabled={busy}
      className="tw:cursor-pointer tw:border-0 tw:bg-transparent tw:p-0 tw:font-sans tw:text-sm tw:font-medium tw:text-highlight-text tw:underline tw:disabled:opacity-60"
    >
      {label}
    </button>
  );
}

/**
 * **The other row of the C3 table, as a whole page**: the owned route said 401
 * and the public route said 404, so we know neither whose this is nor whether
 * anyone may read it.
 *
 * Its own branch in `ArticlePage` rather than the existing `error` one, which is
 * a corner logo and a `<pre>` with nothing to press — and this is the one state
 * in the app where the reader can actually fix it. Not a link to `/login`
 * either: `App.tsx`'s login route bounces a reader the browser still thinks is
 * signed in straight back to the shelf, which is how this ended up needing a
 * state of its own.
 *
 * Shaped like `NotSharedPage` below on purpose — same logo, same measure, same
 * heading weight — because from the reader's side these are two answers to the
 * same question, and a different-looking page would suggest a different kind of
 * problem.
 */
export function ReauthRequiredPage() {
  /* **Its own tab title, and it took a browser pass to find out why.** This
     borrowed `not-shared` at first, on the reasoning that the tab must not
     confirm an article exists. But *"Not shared"* is itself a claim about the
     document, and this is the one state where we cannot make one — and
     `useDocumentTitle` mirrors the title into an `aria-live` region, so a screen
     reader was announcing it over a page that says something else.
     page-title.ts § reauth-required. */
  useDocumentTitle(pageTitle({ kind: "reauth-required" }));
  return (
    <>
      <HomeLogo />
      {/* **The corner pair, because this page has no bar to put it in.**
          `App.tsx` stopped drawing the corner Feedback trigger on the `read`
          route on 2026-09-06 — the pages that mount a `Dock` draw it in the bar
          — and this is one of the four `ArticlePage` branches that mount none.
          Beside the wordmark rather than inside the `<main>`, because the two
          are a pair: `.logo-home` and `.fb-button` are both fixed in the
          window's top corners, and the bars this page does not have are what
          reserve the room for them (FeedbackButton.tsx § The bars have to
          reserve the space).

          A reader who cannot get past this screen is a plausible reader for a
          bug report, and this is the one state in the app they can actually
          fix — so losing the button here would be losing it exactly where it is
          most likely to be wanted. It draws nothing for a stranger: with no
          session there is no `FeedbackHost` above it. */}
      <FeedbackTrigger variant="corner" />
      <main className="tw:mx-auto tw:max-w-xl tw:px-6 tw:pt-24 tw:font-sans">
        <h1 className="tw:m-0 tw:mb-3 tw:font-sans tw:text-2xl tw:text-foreground">
          {REAUTH_REQUIRED_HEADING}
        </h1>
        <p className="tw:m-0 tw:mb-4 tw:text-sm tw:text-ink-faint">{REAUTH_REQUIRED}</p>
        {/* **The same two lines as *Continue signed out*, under a label that is
            true here and false there.** Signed out at an address nobody has
            shared, the reload reaches `LandingPage` — which draws the sign-in
            controls itself and leaves `/read/:slug` in the address bar, so
            signing in lands the reader back on this piece (auth-return.ts). */}
        <ClearDeadSessionButton label={SIGN_IN_AGAIN} />
        {/* **No `SiteFooter` here, and this comment is the reason it is
            missing.** These two pages have a bottom and would take the row
            happily, and an earlier draft of this change gave it to them: a
            reader told they cannot have this article is a plausible reader for
            "what does this thing do". But they are at a `/read/` address, and
            Greg's exclusion is written about the path — *"NOT on any `/read/*`
            pages"*. A cross-family review called the reinterpretation
            rationalising and was right: the brief is the brief until Greg says
            otherwise, and this is the cheap direction to be wrong in.
            SiteFooter.tsx § Where it goes. */}
      </main>
    </>
  );
}

/**
 * **The third sentence, as a whole page**: signed in, and this document is not
 * shared with anybody.
 *
 * A stranger never reaches this — they get the landing page, exactly as they do
 * at every other address they are not entitled to, so there is one signed-out
 * page rather than two (App.tsx). Somebody signed in has already proved they
 * are a person, so there is nothing left to protect by showing them the pitch
 * instead of the answer.
 *
 * It does not confirm that the article exists, and `NOT_SHARED` is written so
 * that the advice it gives is conditional for the same reason: a slug you do not
 * own is a 404 rather than a 403, and that rule does not stop applying because
 * the reader is friendly.
 */
export function NotSharedPage() {
  /* The tab, which this page did not set until 2026-08-30 — see the
     `not-shared` variant in page-title.ts for what went wrong without it. It
     says what the heading below says and nothing more: the tab must not be the
     thing that confirms an article exists. */
  useDocumentTitle(pageTitle({ kind: "not-shared" }));
  return (
    <>
      <HomeLogo />
      {/* The corner pair, for the reason `ReauthRequiredPage` gives above — and
          here the reader is always signed in (a stranger gets the landing page),
          so the trigger is always drawn. */}
      <FeedbackTrigger variant="corner" />
      <main className="tw:mx-auto tw:max-w-xl tw:px-6 tw:pt-24 tw:font-sans">
        <h1 className="tw:m-0 tw:mb-3 tw:font-sans tw:text-2xl tw:text-foreground">
          Not shared
        </h1>
        <p className="tw:m-0 tw:text-sm tw:text-ink-faint">{NOT_SHARED}</p>
        {/* No footer, for the reason `ReauthRequiredPage` gives above. */}
      </main>
    </>
  );
}
