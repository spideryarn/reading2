/**
 * The furniture the marketing pages share: the top bar, the footer, a framed
 * screenshot, headings, a bento tile, and the two calls to action. Lifted out of
 * LandingPage.tsx on 2026-09-03 when the features page arrived, so the two pages
 * cannot drift into two figures — widened on 2026-09-03 (afternoon) when both
 * were redesigned, and `/pricing` joined them on 2026-09-04.
 *
 * ## The visual language lives in CSS, not here
 *
 * Every `site-*` class is defined in one block at the foot of styles.css, with
 * the reasoning beside it. That is deliberate: these are used on all three
 * pages, so they are a *system*, and docs/project/design-css-overview.md § Which
 * mechanism owns what puts a system in that file rather than in a utility
 * string repeated down three components. `tw:` utilities stay for per-element
 * nudges, which is what they are good at.
 *
 * ## The posture was Greg's call, against advice
 *
 * Full modern-SaaS — glow, display type, a tilt, a bento, scroll-reveal — chosen
 * 2026-09-03 over the two more restrained options, both of which had been
 * recommended to him on brand grounds. The plan says so in full, including who
 * argued what: docs/plans/260903g-redesign-the-signed-out-marketing-pages.md.
 *
 * ## Two rules that are easy to break here
 *
 * **A claim on these pages is checked against the code, never against a doc
 * about the code.** The page said "six diagrams" for a day, having been written
 * from a doc, when there were four.
 *
 * **The words are Greg's**, and every sentence on these pages carries a comment
 * naming its source, or `[tissue]` for the connecting lines an agent wrote —
 * docs/project/positioning.md § Whose words. Restructuring is allowed to move a
 * sentence; it is not allowed to rewrite one.
 *
 * How to shoot the pictures these components frame, and what makes a shot bad:
 * docs/project/marketing-pages.md.
 */
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { MODE_CATALOG } from "../mode-catalog.js";
import type { Mode } from "../modes.js";
import { FeedbackTrigger } from "./FeedbackButton.js";
import { libraryHomeTitle } from "./library-home-title.js";
import { Link } from "./Link.js";
import { LogoLetters, LogoMark } from "./LogoGlyphs.js";
import { useLogoAnimation } from "./logo-animation.js";
import { FEATURES_HREF, PRICING_HREF, PRIVACY_HREF, loginHref } from "./router.js";
import type { Shot as ShotRecord } from "./shots.js";

/** The pages a stranger is sent to that read as documents rather than heroes —
 *  the ones `DocumentPage` draws. Values are their route kinds (router.ts). */
export type DocumentHere = "help" | "changelog" | "privacy" | "contact" | "opensource";

/** The width the page shell runs to. Prose inside it stays much narrower. */
export const SHELL = "tw:mx-auto tw:w-full tw:max-w-6xl tw:px-6";

/**
 * **The spider and the two words, with the second one orange.** Nothing more —
 * no pill, no link.
 *
 * **The spider joined on 2026-09-29**, and this comment said "no logo mark"
 * until then. Greg, SPIDERYARN-READING2-4X: *"include the Spideryarn logo next
 * to "Spideryarn Reading" (in the top left, and bottom-left). And same for
 * logged-in footer."* It goes *in here* rather than beside each caller so
 * that nothing can draw the words without the mark — the drift argument
 * below, applied one level down. The markup is `.logo-mark > .logo-image`,
 * the same as HomeLogo, DockHome and the shelf's spider, because that is what
 * styles/logo-animations.css keys its animations off.
 *
 * **It does not animate itself; the caller hosts the hook**, the same way the
 * caller owns the link. The bar spreads `useLogoAnimation()` on its home link
 * (hover, and a long press that does not navigate); the footer wraps this in
 * a span with `{ tap: true }`, because a tap there does nothing else. One host
 * per copy, so no spider ever plays twice.
 * docs/plans/260929a-logo-beside-the-wordmark-beta-to-the-right-no-shelf-tagline.md.
 *
 * **The whole set since 2026-09-29, not only the mark animations.** The name
 * was plain text until then, so `lettersDrawn` found nothing and only the mark
 * animations were offered; it is `LogoLetters` now, the same ten spans
 * HomeLogo draws (LogoGlyphs.tsx).
 * docs/plans/260929c-back-links-become-icons-with-tooltips-and-one-animated-wordmark-reused.md.
 *
 * It exists as a component because it is now drawn in two places that do not
 * otherwise share code: the bar at the top of this file, and the foot of
 * SiteFooter.tsx, which is a *general* component that also draws on the shelf
 * and `/profile`. Two hand-written copies of a wordmark is how one of them ends
 * up a different weight for a month before anyone notices, and this file's own
 * header is an argument about exactly that kind of drift.
 *
 * **Not a link, and the caller adds one if it wants one.** The nav wraps it in
 * a link to `/`; the footer deliberately does not, because the footer's whole
 * rule is that it never offers the page under the reader's feet, and a wordmark
 * pointing at `/` on `/` would break it. **Not `HomeLogo` either** — that is
 * `position: fixed` and always links to the library, neither of which a bar or
 * a footer wants.
 *
 * The size is the caller's, since the two want different ones, so `className`
 * carries a `tw:text-*` and nothing else needs to be a prop. **The spider is
 * sized in `em` to follow it**: 1.25em is HomeLogo's 20px beside the bar's
 * 16px text, and scales down with the footer's smaller words.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={`tw:inline-flex tw:items-center tw:gap-[0.4em] tw:font-sans tw:font-medium tw:text-foreground ${className ?? ""}`}
    >
      <LogoMark className="tw:h-auto tw:w-[1.25em]" />
      {/* **The name is ten `.logo-letter` spans since 2026-09-29**, so the
          host offers the whole set rather than the spider's six —
          Greg: *"The contact page has all the lovely logo+sitename
          animations, but the other pages don't."* A wrapper of their own,
          because the stagger is `:nth-child` over exactly these ten, and
          "Reading" stays plain text after it. LogoGlyphs.tsx.

          **The weight and colour on the outer span are "Reading"'s**: the
          letters carry their own (600, white — styles/tokens.css §
          .logo-letter), so the name steps up from the word after it, which
          is the right way round. Since 2026-10-02, plan 261002e. */}
      <span>
        <span>
          <LogoLetters />
        </span>{" "}
        <span className="site-wordmark-rest tw:text-highlight-text">Reading</span>
      </span>
    </span>
  );
}

/**
 * The marketing bar: wordmark left, page links right.
 *
 * **`/read/public` joined the marketing pages on 2026-09-04**, though it is not
 * itself a marketing page.
 * `/read/public` (PublicLibraryPage.tsx) is a list of somebody's shared
 * articles, and it borrows this bar because it is somewhere a stranger is
 * *sent* and needs a way to the rest of the site. It borrows nothing else here,
 * and it is deliberately not in `LINKS` below.
 *
 * **It joined `SiteFooter`'s list on 2026-09-16 and not this one**, which this
 * sentence used to bracket together and which are two different decisions.
 * Greg asked for the shelf in the footers (SiteFooter.tsx § `LINKS`); this bar
 * stayed as it was for the reason `/contact` also stayed out of it — below `sm`
 * a stranger sees exactly one page link and *Sign in*, measured to fit at the
 * 320px reflow width, and another always-on entry puts it back over. So the row
 * at the foot of the page grows and the bar at the top does not, and that
 * asymmetry is a measurement rather than an oversight.
 *
 * It is sticky and translucent, and it grows a hairline border only once the
 * page has scrolled — done in CSS with `animation-timeline: scroll()`, so there
 * is no scroll listener and no React state to get wrong. Where that is
 * unsupported it simply stays borderless, which is the right look at the top of
 * the page and an acceptable one below it.
 *
 * **`signedIn` has no default, and that is the point of it.** Features, Pricing,
 * public-readable sharing and the public library are mounted signed in as well
 * as signed out (App.tsx), and *Sign in* is the one entry whose destination exists only for a
 * stranger — see the comment on it below. A defaulted prop would let the next
 * caller inherit a dead link without saying anything, which is exactly how this
 * one got here, so every caller answers the question.
 */
export function SiteNav({
  here,
  signedIn,
}: {
  /**
   * Which page is drawing this bar, so it can drop its own link.
   *
   * **`public-library` is the odd one and is the reason two rules below stopped
   * being written as `here === "pricing"`.** `/read/public` (PublicLibraryPage.tsx)
   * wears this bar since 2026-09-04 without being one of the three pages the bar
   * links to, so *nothing* drops for it — and the two entries that were phrased
   * as "am I pricing?" had to become "am I one of the pages this entry names?",
   * which is the question they were always asking. The values match the route
   * kinds in router.ts so a reader can grep one string.
   *
   * `login` is the sign-in page (SignInPage.tsx), and what drops for it is
   * *Sign in* — the link to the page under the reader's feet.
   *
   * **The five document pages joined on 2026-10-07** (`DocumentPage.tsx`,
   * plan 261007h F4b): signed out, `/help`, `/changelog`, `/privacy`,
   * `/contact` and `/opensource` wear this bar instead of a lone house. Like
   * `public-library`, none of them is one of the bar's own links except
   * `privacy`, and what drops for it is *Privacy*.
   */
  here: "home" | "features" | "pricing" | "public-library" | "login" | DocumentHere;
  /** Whether the reader looking at this bar already has an account open. */
  signedIn: boolean;
}) {
  const link =
    "tw:text-sm tw:text-muted-foreground tw:no-underline tw:transition-colors tw:hover:text-foreground";
  /* Below `sm` the bar carries exactly one page link and *Sign in*, and that is
     a measurement rather than a preference: it was measured to fit at the 320px
     reflow width with two entries in it, and a third always-on one puts it back
     over. So everything except the first link is `sm:`. */
  const secondary = `${link} tw:hidden tw:sm:inline`;
  const anim = useLogoAnimation();
  /* Signed in, this wordmark replaces `HomeLogo` on the four pages that carry
     the bar, so it keeps that control's destination tooltip and build stamp.
     Signed out there is no library to go back to, and the bar did not carry
     that tooltip before this replacement. */
  const homeTitle = signedIn ? libraryHomeTitle() : undefined;
  return (
    <nav className="site-nav">
      {/* The shell's own `px-6` is halved below `sm`, and the gap with it.
          `whitespace-nowrap` on both halves stops the bar wrapping to three
          lines at 390px — "Spideryarn / Reading", the pill, "Sign / in" — but
          nowrap alone turns a wrap into a sideways scroll, and at the 320px
          reflow width the measured content needs about 331px. Narrower padding
          and a smaller gap buy the 11px back. Cross-family review, finding 4.

          **Re-measured 2026-09-29, when the spider joined the wordmark** (about
          26px more on the left): zero overflow on the document, the bar and the
          footer at 320 and 390 on `/`, `/features` and `/pricing`, one 56px
          row. The pill that used to sit on the left is `sm:` only, so it was
          never part of the phone budget. docs/plans/260929a-…. */}
      <div
        className={`tw:mx-auto tw:flex tw:h-14 tw:w-full tw:max-w-6xl tw:items-center tw:justify-between tw:gap-3 tw:px-3 tw:sm:gap-6 tw:sm:px-6`}
      >
        {/* **The animation host is the link**, as on HomeLogo: a hover plays
            one, a long press plays one without navigating, a tap goes home.
            SiteBits.tsx § `Wordmark` says why the hook lives here and not in
            there. `site-wordmark-host` carries the long-press lines `.logo`
            gives the other copies (styles/dock.css). */}
        <Link
          href="/"
          className={`site-wordmark-host tw:flex tw:shrink-0 tw:items-center tw:whitespace-nowrap tw:no-underline ${anim.className}`}
          aria-label="Spideryarn Reading, home"
          data-tip={homeTitle}
          {...anim.handlers}
        >
          <Wordmark className="tw:text-base" />
        </Link>
        <div className="tw:flex tw:shrink-0 tw:items-center tw:gap-4 tw:whitespace-nowrap tw:sm:gap-5">
          {/* **Beta, on the right since 2026-09-29.** Greg,
              SPIDERYARN-READING2-4X: *"move the "Beta" to the right-hand-side
              of the Header (just before "Features") so it's a bit less
              prominent."* First in this cluster, so it is just before Features
              on the landing page and just before Home everywhere else. Still
              `sm:` only — below it the bar has no room, which is the budget the
              comment above measures. */}
          <span className="tw:hidden tw:rounded-full tw:border tw:border-highlight/50 tw:px-2 tw:py-px tw:text-[length:max(var(--text-min),0.6rem)] tw:font-semibold tw:uppercase tw:tracking-widest tw:text-highlight-text tw:sm:inline">
            Beta
          </span>
          {/* **The one always-on link**, and it is whichever of Home/Features
              is not the page you are standing on. `/pricing` joined this family
              on 2026-09-04 and takes Home, which is the more useful of the two
              from a page somebody was *sent* rather than one they browsed to. */}
          {here === "home" ? (
            <Link href={FEATURES_HREF} className={link}>
              Features
            </Link>
          ) : (
            <Link href="/" className={link}>
              Home
            </Link>
          )}
          {/* Each page drops its own link rather than drawing it dead — the
              same rule SiteFooter.tsx follows, and for the same reason: a link
              to the page under the reader's feet is a link that visibly does
              nothing. From `/features` the always-on link above is already
              Home, so Features is the one missing here; from `/pricing` both
              of these appear and Pricing is the one missing. */}
          {here !== "home" && here !== "features" && (
            <Link href={FEATURES_HREF} className={secondary}>
              Features
            </Link>
          )}
          {/* Greg, 2026-09-03, when Stripe went live: pricing wants a link at
              the top, not only in the footer. */}
          {here !== "pricing" && (
            <Link href={PRICING_HREF} className={secondary}>
              Pricing
            </Link>
          )}
          {here !== "privacy" && (
            <Link href={PRIVACY_HREF} className={secondary}>
              Privacy
            </Link>
          )}
          {/* **The sign-in page, since 2026-10-01** — Greg, report spya-p6s5a4:
              *"let's create a separate sign-in page and signpost to it at the
              top and bottom"*. Until then this jumped to a panel on `/` or
              `/pricing`, and getting that fragment right on every page took two
              dead links to find (cross-family review finding 3, stage 2 code
              review finding 1); `tests/site-nav-sign-in.test.tsx` keeps the
              rule that came out of it.

              **`next` from the two pages where where-you-were matters.** The
              landing page is drawn at addresses that are not its own — an
              unshared `/read/<slug>`, `/add/…`, `/profile` — and that address is
              the one the reader should come back to. `/pricing` brings them back
              to the plans, where a tier pressed before signing in is picked up
              (buy-intent.ts). From `/features` and `/read/public` the shelf is
              the better landing, which is where `/login` goes anyway.
              docs/plans/261001m.

              **And it is drawn only for a stranger**, because for anybody else
              it goes nowhere: App.tsx answers a signed-in `/login` with the
              shelf. */}
          {!signedIn && here !== "login" && (
            <Link
              href={loginHref(
                here === "home" || here === "pricing"
                  ? { next: location.pathname + location.search }
                  : {},
              )}
              className={link}
            >
              Sign in
            </Link>
          )}
          {/* **Feedback, last, and only signed in** — the slot *Sign in* holds
              for a stranger. It was the fixed corner button until 2026-10-01,
              drawn on top of this row's last link (spya-xgn06m); App.tsx §
              `drawsSiteNav` now leaves the corner off these pages. Its word
              goes below `sm` — `FEEDBACK_SHAPE.nav` says why. */}
          {signedIn && <FeedbackTrigger variant="nav" />}
        </div>
      </div>
    </nav>
  );
}

/**
 * The orange button. One per page, and it is the only filled thing on it.
 *
 * A `Link` since 2026-10-01, when it stopped jumping to a fragment on its own
 * page and started going to `/login` (docs/plans/261001m). It was a plain `<a>`
 * because `navigate()` ignores the hash.
 */
export function PrimaryCta({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="site-cta site-cta-primary">
      {children}
      <ArrowRight size={16} />
    </Link>
  );
}

/** The outlined button beside it. */
export function GhostCta({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="site-cta site-cta-ghost">
      {children}
    </Link>
  );
}

/**
 * A screenshot, framed so it reads as a raised object rather than a hole in the
 * page. `.site-frame` carries the border, the lift and — the load-bearing part —
 * an inset highlight along the top edge, which is what actually separates a dark
 * screenshot from a dark page.
 */
export function Frame({
  shot,
  eager = false,
  hero = false,
  className = "",
}: {
  shot: ShotRecord;
  eager?: boolean;
  /** The one shot above the fold: gets the lit edge, and is never lazy. */
  hero?: boolean;
  className?: string;
}) {
  return (
    <div className={`site-frame ${hero ? "site-frame-hero" : ""} ${className}`}>
      <img
        src={shot.src}
        alt={shot.alt}
        width={shot.w}
        height={shot.h}
        /* Above the fold and the point of the page; everything else can wait
           until it is scrolled to. */
        loading={eager || hero ? "eager" : "lazy"}
        decoding={hero ? "sync" : "async"}
      />
    </div>
  );
}

/**
 * One landscape screenshot at the full width of the shell, with its caption in
 * a narrow block above it.
 *
 * **This is deliberately not a two-column text-beside-image row**, which is what
 * it was for the first hour of the redesign and which the surveyed marketing
 * sites mostly do. Their screenshots are of dashboards, where the shape is the
 * point; ours are of *text*, and a 1440px-wide capture drawn 689px wide renders
 * the app's own prose at 48% — legible as a texture and not as words. A page
 * selling careful reading cannot show unreadable reading.
 *
 * So: the picture gets the whole shell (1152px, about 80% scale) and the words
 * go above it. The rhythm comes from `offset`, which nudges alternate captions
 * to the right, rather than from swapping sides.
 */
export function Showcase({
  shot,
  title,
  children,
  eyebrow,
  offset = false,
  eager = false,
  under = false,
  mode,
}: {
  shot: ShotRecord;
  title: string;
  children: ReactNode;
  eyebrow?: string;
  /** The mode this shows, if it is one — `ExperimentalTag` says why. */
  mode?: Mode;
  /** Indent the caption, so consecutive showcases do not march. */
  offset?: boolean;
  eager?: boolean;
  /**
   * This showcase sits under a group `H2` that has already made the point, so
   * its own title drops to an `h3` at label size. Without it `/features` reads
   * "Ask, in place." and then "Select a sentence." in two headings the same
   * size, one above the other, which looks like a mistake because it is one.
   *
   * **It sets the heading level as well as the size**, and that is the point of
   * having one flag rather than two: on the landing page there are no group
   * headings, so a showcase title is a top-level section and must be an `h2` —
   * hard-coding `h3` there jumped the outline straight from `h1` to `h3` for
   * every screen reader (cross-family review, finding 7). Visual reuse must not
   * decide document structure on its own.
   */
  under?: boolean;
}) {
  const Heading = under ? "h3" : "h2";
  return (
    <section className={`site-reveal ${under ? "tw:my-10" : "tw:my-16"}`} data-mode={mode}>
      {/* Indented, not right-aligned. A ragged LEFT edge on a five-line
          paragraph costs the reader the one fixed point their eye returns to on
          every line, which is a strange thing to do on a page about reading. */}
      <div className={`tw:max-w-[52ch] ${offset ? "tw:lg:ml-auto" : ""}`}>
        {eyebrow ? <p className="site-eyebrow tw:mb-3">{eyebrow}</p> : null}
        <ExperimentalTag mode={mode} />
        <Heading
          className={
            under ? "tw:mb-2 tw:font-sans tw:text-lg tw:text-foreground" : "site-h2 tw:mb-3"
          }
        >
          {title}
        </Heading>
        <p className="tw:text-[0.98rem] tw:leading-relaxed tw:text-muted-foreground">{children}</p>
      </div>
      <Frame shot={shot} eager={eager} className="tw:mt-6" />
    </section>
  );
}

/**
 * One of the tall portrait panels — the 720-wide band shots — with its caption.
 *
 * It sets no width of its own, because it is used two ways: three across inside
 * a `Gallery`, and alone inside a `tw:max-w-sm` wrapper. A width here would
 * have to be overridden in one of them, and an overridden width is how two
 * pages end up with two figures again.
 */
export function Portrait({
  shot,
  title,
  children,
  mode,
}: {
  shot: ShotRecord;
  title: string;
  children: ReactNode;
  /** The mode this shows, if it is one — `ExperimentalTag` says why. */
  mode?: Mode;
}) {
  return (
    <figure className="tw:m-0" data-mode={mode}>
      <Frame shot={shot} />
      <figcaption className="tw:mt-4 tw:text-sm tw:leading-relaxed tw:text-muted-foreground">
        <ExperimentalTag mode={mode} />
        <strong className="tw:text-foreground">{title}</strong> {children}
      </figcaption>
    </figure>
  );
}

/**
 * Three portraits across, so six band shots take one screen rather than six.
 *
 * This is most of what took `/features` from 11,000px to something a person
 * will scroll to the end of — the page was thirteen full-width screenshots
 * stacked, and the tall ones were the worst of it.
 */
export function Gallery({ children }: { children: ReactNode }) {
  return (
    <div className="site-reveal tw:my-10 tw:grid tw:gap-7 tw:sm:grid-cols-2 tw:lg:grid-cols-3">
      {children}
    </div>
  );
}

/** A heading, at the one size these pages use for them. */
export function H2({ children, eyebrow }: { children: ReactNode; eyebrow?: string }) {
  return (
    <div className="site-reveal tw:mt-20 tw:mb-5">
      {eyebrow ? <p className="site-eyebrow tw:mb-3">{eyebrow}</p> : null}
      <h2 className="site-h2">{children}</h2>
    </div>
  );
}

/**
 * One of the things the app does, as a tile in the bento.
 *
 * `span` is the tile's width in a six-column grid: the default is a third,
 * `wide` a half, `featured` the whole row. Below 900px the grid is two columns
 * and only `featured` still spans; below 640px it is one.
 */
export function Tile({
  name,
  children,
  span = "",
  mode,
}: {
  name: string;
  children: ReactNode;
  span?: "" | "wide" | "featured";
  /** The mode this tile describes, if it is one — `ExperimentalTag` says why. */
  mode?: Mode;
}) {
  return (
    <div className={`site-panel site-panel-hover tw:p-5 ${span}`} data-mode={mode}>
      <ExperimentalTag mode={mode} />
      <h3 className="tw:mb-2 tw:font-sans tw:text-base tw:text-foreground">{name}</h3>
      <p className="tw:text-sm tw:leading-relaxed tw:text-muted-foreground">{children}</p>
    </div>
  );
}

/**
 * **The small *Experimental* tag over a mode's title, drawn from the code
 * rather than written into the caption.** Given a `mode`, it appears if and
 * only if `MODE_CATALOG[mode].experimental` is true, so a mode that leaves the
 * switch loses its tag with no caption to edit. Typing "(experimental)" into
 * the words would have gone stale three times already: Structure, Skim and
 * the thread each left the switch. docs/plans/261002b-…, Stage 1.
 *
 * What the tag means is said once, near the top of `/features`, not here. The
 * callers' `data-mode` is what tests/features-page-modes.test.tsx finds them by.
 */
function ExperimentalTag({ mode }: { mode: Mode | undefined }) {
  if (!mode || !MODE_CATALOG[mode].experimental) return null;
  return <span className="site-experimental">Experimental</span>;
}

/** A row in a plain list, where a tile would be too much furniture. */
export function Feature({ name, children }: { name: string; children: ReactNode }) {
  return (
    <li>
      <strong className="tw:text-foreground">{name}</strong> {children}
    </li>
  );
}

/* **`SiteFooter` was here until 2026-09-03**, and it is now the general one in
   SiteFooter.tsx. These three pages called it with `variant="marketing"` to keep
   the taller spacing this design chose, until 2026-09-08 gave the footer enough
   mass to close a page on one measure and the prop went — SiteFooter.tsx
   § `SPACING`. Two components with one name and the same job
   arrived on the same day in two worktrees and met at a merge; Greg's call was
   one component. The provenance sentence — every picture is a real article read
   in Spideryarn — did not move: it is each page's own child text, because it is
   a promise about *these pages* rather than a fact about the site.
   docs/project/marketing-pages.md § Say what the pictures are. */
