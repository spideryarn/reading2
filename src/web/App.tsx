import { useEffect, useRef, useSyncExternalStore } from "react";
import { Library } from "./Library.js";
import { AddFromExtension } from "./AddFromExtension.js";
import { AuthCallback } from "./AuthCallback.js";
import { SignedInShell } from "./BackLink.js";
import { HomeLogo } from "./HomeLogo.js";
import { isAdmin } from "../admin.js";
import { LazyPage, type PageLoader } from "./LazyPage.js";
import { LandingPage } from "./LandingPage.js";
import { NotFoundPage } from "./NotFoundPage.js";
import { PrivacyPage } from "./PrivacyPage.js";
import { ContactPage } from "./ContactPage.js";
import { OpenSourcePage } from "./OpenSourcePage.js";
import { FeaturesPage } from "./FeaturesPage.js";
import { PublicLibraryPage } from "./PublicLibraryPage.js";
import { PricingPage } from "./PricingPage.js";
import { PublicReadableSharingPage } from "./PublicReadableSharingPage.js";
import { SignInPage } from "./SignInPage.js";
import { OAuthConsentPage } from "./OAuthConsentPage.js";
import { useSession } from "./useSession.js";
import { useJobSession } from "./useJobs.js";
import { SignedInReader } from "./lib/made-for.js";
import { ProfilePage } from "./ProfilePage.js";
import { AddPage } from "./AddPage.js";
import { AddStopped } from "./AddStopped.js";
import {
  type AddVisit,
  addAddress,
  nextAddVisit,
  recoverExtensionVisit,
  rememberExtensionVisit,
} from "./add-visit.js";
import {
  type AdminPage,
  adminOnly,
  allowedWhileViewingAs,
  CALLBACK_HREF,
  LIBRARY_HREF,
  loginHref,
  navigate,
  parseRoute,
  type Route,
  useRoute,
} from "./router.js";
import { loginNext, takeReturn } from "./auth-return.js";
import type { User } from "@supabase/supabase-js";
import { FeedbackHost, FeedbackTrigger } from "./FeedbackButton.js";
import { ArticlePage } from "./article/ArticlePage.js";
import { useLastView } from "./last-view.js";
import { onViewAsEnd, viewAsEnded, viewAsNonce } from "./lib/view-as.js";
import { NotWhileViewingAs } from "./ViewAsBar.js";
import { useViewAsState } from "./view-as-session.js";

/**
 * **The routes whose code is not in the reader's initial download** — the
 * admin pages, `/design`, `/changelog` and `/help`. `LazyPage.tsx` has the
 * reasoning; these are the loaders it takes. `tests/eager-client-graph.test.ts`
 * reads them from the graph, so a new one is walked without being listed there.
 *
 * Named-export adapters rather than `lazy(() => import("./AdminPage.js"))`,
 * because `React.lazy` reads `module.default` and no page has one — the
 * bare form would send every visit to the failure surface. And **module
 * scope**, because a loader's identity is a `useMemo` dependency: an inline
 * arrow would build a new lazy type, and start a new fetch, on every render.
 */
const loadAdminHome = () => import("./AdminPage.js").then((m) => ({ default: m.AdminHome }));
const loadAdminUsers = () => import("./AdminPage.js").then((m) => ({ default: m.AdminUsersPage }));
const loadAdminFeedback = () =>
  import("./AdminPage.js").then((m) => ({ default: m.AdminFeedbackPage }));
const loadAdminCosts = () =>
  import("./AdminCostsPage.js").then((m) => ({ default: m.AdminCostsPage }));
const loadAdminVouchers = () =>
  import("./AdminVouchersPage.js").then((m) => ({ default: m.AdminVouchersPage }));
const loadAdminArticles = () =>
  import("./AdminArticlesPage.js").then((m) => ({ default: m.AdminArticlesPage }));
const loadAdminMockups = () =>
  import("./AdminMockupsPage.js").then((m) => ({ default: m.AdminMockupsPage }));
/* One mockup: it reads its id from `useRoute`, since a loaded page takes no props. */
const loadAdminMockup = () =>
  import("./AdminMockupsPage.js").then((m) => ({ default: m.AdminMockupPage }));
/* One loader per admin page, keyed by the union, so a page added to
   `AdminPage` without a loader is a compile error rather than a fall-through
   to the index — the same reason page-title.ts keys its titles this way. */
const ADMIN_LOADERS: Record<AdminPage, PageLoader> = {
  home: loadAdminHome,
  users: loadAdminUsers,
  feedback: loadAdminFeedback,
  vouchers: loadAdminVouchers,
  costs: loadAdminCosts,
  articles: loadAdminArticles,
  mockups: loadAdminMockups,
  mockup: loadAdminMockup,
};
const loadDesign = () => import("./DesignPage.js").then((m) => ({ default: m.DesignPage }));
/* `/changelog`'s own reason, beside `/design`'s: the parsed NDJSON file is
   210 KB and would otherwise land in every reader's first download for a page
   almost nobody opens — docs/project/changelog.md § The page. */
const loadChangelog = () =>
  import("./ChangelogPage.js").then((m) => ({ default: m.ChangelogPage }));
/* `/help`'s reason is the changelog's in miniature: pages of prose, one per
   mode and topic, that a reader opens when stuck rather than on every visit —
   so not in the first download. One chunk for all of them: every address
   under `/help` is this one component, which asks the router which page
   (help/HelpPage.tsx § One component for every address under `/help`).
   docs/plans/261002b-help-page.md. */
const loadHelp = () => import("./help/HelpPage.js").then((m) => ({ default: m.HelpPage }));



/**
 * **Does this reader, at this address, get the shelf?**
 *
 * Two ways in, and the second is easy to forget: the address itself, and *any*
 * administrator-only address reached by somebody who is not the administrator —
 * `SignedIn` answers those with the shelf rather than a refusal, deliberately
 * (docs/project/admin.md § why the shelf and not the 404 page).
 *
 * **It is a function because two places have to agree, and for one day they did
 * not.** When the Feedback trigger moved into the shelf's masthead on
 * 2026-09-08, the corner trigger's condition was written as
 * `route.kind !== "library"` — true of `/design`, which for an ordinary reader
 * *is* the shelf. So those two addresses drew a masthead trigger and a corner
 * one: two Feedback buttons on one screen, the exact thing
 * tests/dock-corner-controls.test.tsx exists to forbid, and green in every suite
 * because neither address was in its walk. GPT Sol found it in review.
 *
 * The lesson is in the signature rather than in a comment: the question a
 * corner control has to ask is **what page is this**, which depends on the
 * reader, and not **what route is this**, which does not. Anything that renders
 * the shelf must come through here.
 */
function drawsShelf(route: Exclude<Route, { kind: "callback" }>, user: User): boolean {
  return route.kind === "library" || (adminOnly(route) && !isAdmin(user.id));
}

/**
 * **The signed-in pages that wear `SiteNav`**, which carries its own Feedback
 * trigger for a signed-in reader (SiteBits.tsx, `FEEDBACK_SHAPE.nav`) — so the
 * corner one must not be drawn over it. Until 2026-10-01 it was, on top of the
 * nav's right-hand link (spya-xgn06m, docs/plans/261001j-…).
 *
 * A list of route kinds, and it has to be the same list as the branches below
 * that mount one of these four pages; tests/dock-corner-controls.test.tsx walks
 * them and counts.
 *
 * **A set rather than `route.kind === …` comparisons**, because
 * tests/public-readable-sharing-page.test.tsx counts that exact text in this
 * file to prove the page is mounted on both arms, and a predicate spelled the
 * same way reads as a third mount.
 */
const SITE_NAV_ROUTES: ReadonlySet<Route["kind"]> = new Set([
  "features",
  "public-sharing",
  "pricing",
  "public-library",
]);

function drawsSiteNav(route: Route): boolean {
  return SITE_NAV_ROUTES.has(route.kind);
}

/** Every page except those with a chrome row of their own to put Feedback in:
 *  the bottom bar, the shelf's masthead, the site nav. Argued where it is
 *  used, in `App`. */
function drawsCornerFeedback(route: Exclude<Route, { kind: "callback" }>, user: User): boolean {
  return route.kind !== "read" && !drawsShelf(route, user) && !drawsSiteNav(route);
}

/**
 * Which page you are on, and nothing else.
 *
 * The path says which article (`/read/<slug>`) and which of its views
 * (`/metadata`, or the reading view itself; `/tweets` redirected to `?mode=tweets` from 2026-09-29), or that you want the
 * shelf (`/`); the query string says how you are looking at it. See router.ts
 * for that division, and params.js for the parameters themselves.
 */
export function App() {
  const route = useRoute();
  const { session, user, loading, known } = useSession();

  /**
   * **The one thing that keeps an import moving while the reader reads.**
   *
   * On Vercel the browser is the worker, and until 2026-09-01 the loop that
   * drove it lived in `useJobs` — mounted from the shelf, the add page and,
   * through `useStepJob`, the reading view. Every branch below is an early
   * `return`, so there is no persistent shell component at all, and driving an
   * import therefore depended on whether the page the reader happened to open
   * mounted one of those. On `/profile`, `/design`, `/admin` and the landing
   * page it mounted none, and the import stopped. It is a tab-level service now
   * (src/web/jobEngine.ts) and this is where its session begins and ends; the
   * effect itself is `useJobSession` in useJobs.ts, so that a test can render
   * the real one rather than a copy of it.
   */
  useJobSession(user?.id ?? null, session?.access_token ?? null);

  /**
   * **Whose add visit this is**, when the address is an `/add/` one — the
   * rule, and why there is one, is src/web/add-visit.ts.
   *
   * **Here, above the signed-out branch below**, because that branch unmounts
   * every signed-in page: reader A signing out and reader B signing in at the
   * same address has to be seen as a change of reader, and anything kept
   * further down would have forgotten A by then.
   *
   * **A ref written during render, on purpose.** The answer has to be right in
   * the very render that first sees the new reader, so that A's page is gone
   * from that commit and not one effect later. `nextAddVisit` gives the same
   * visit back when asked twice with the same answers, so StrictMode's second
   * render changes nothing.
   * docs/plans/261006e-add-page-forgets-everything-when-the-reader-changes.md § 1.
   */
  const addVisitRef = useRef<AddVisit | null>(null);
  const loginReturn = route.kind === "login" ? loginNext(location.search, CALLBACK_HREF) : null;
  const address = addAddress(route, loginReturn);
  let visitStorage: Storage | null = null;
  try {
    visitStorage = window.sessionStorage;
  } catch {
    /* The ref still protects account changes that do not reload the page. */
  }
  const heldVisit = recoverExtensionVisit(addVisitRef.current, address, visitStorage);
  const addVisit = nextAddVisit(heldVisit, address, user?.id ?? null);
  addVisitRef.current = addVisit;
  rememberExtensionVisit(addVisit, visitStorage);

  /**
   * **Nothing here tells the experimental-features store who is reading.** It
   * used to, from an effect beside this one, and that was a frame too late: a
   * passive effect runs after its children have rendered, so on an account
   * switch every `Dock` on the page drew once from the previous account's
   * snapshot. The store subscribes to `onAuthStateChange` itself now, in the
   * same notification pass as `useSession` — src/web/experimental-store.ts
   * § the store listens for it itself.
   *
   * **The store starts listening on its first subscriber**, and asks the
   * server for nobody until then. From 2026-10-06 to 2026-10-08 that was this
   * component, on every route, through `useLastView` below, which took
   * "signed in" from the store; it takes it from the reader id now (CR3 of
   * docs/plans/261007p-code-review-sol.md), so `App` no longer subscribes.
   * The subscribers are the components that use the switch — among them
   * those that mount a `Dock` (`Reader`, `Metadata` and `VisitorDock` in
   * PublicPages.tsx), which call `useExperimental()` and hand the answer
   * down as a prop, because the bar is told rather than going and getting it
   * (Dock.tsx § experimental).
   * A stranger still asks for nothing: the store issues no request for a
   * signed-out reader, who is off because we decided.
   *
   * A keep-awake subscriber sat here briefly — `subscribe(() => {})`, ignoring
   * what it heard — so that the switch was read once up front rather than when
   * a page mounted. It bought a round trip's head start and existed mainly to
   * keep a trace assertion true, which is the wrong way round. What replaced it
   * was the real subscriber in `Reader`.
   */

  /* Keep the arrival identity above the auth branches: signing out remounts
     ArticlePage while this tab's address can still hold the previous reader's
     view. A non-article route advances the identity without reading or saving.

     `known`, not `!loading`: the loading deadline passes without an answer on
     a slow start, and taking that for "signed out" would make the answer that
     follows look like a change of reader and strip a shared link's parameters
     (tests/last-view-late-session.test.tsx). */
  useLastView(
    known && route.kind === "read" ? route.slug : null,
    route.kind === "read" ? route.view : "article",
    user?.id ?? null,
  );

  /* **The callback is answered before the gate**, and it has to be: the reader
     arriving here is by definition not signed in yet, and sending them to the
     sign-in screen would throw away the code they came back with. */
  if (route.kind === "callback") return <AuthCallback />;

  /* Nothing, not a spinner. This is one frame between page load and the SDK's
     first `INITIAL_SESSION`, and a spinner that flashes on every reload reads
     as slowness rather than as care. */
  if (loading) return null;

  /* **A whole-app gate rather than a route**, because who you are is not view
     state and docs/project/url-state.md says view state is what lives in the
     URL. The address you were at is still in the address bar when you come
     back — which is the point.

     **What it shows is the landing page, wherever you were heading.** Greg's
     call, 2026-08-27, asked as a question and answered as the simpler of two:
     a deep link to an article gets the same front door as `/` rather than a
     short prompt, so there is one signed-out page rather than two. The address
     bar still holds the article, so signing in lands you on it.

     `/login` is the exception, and the only one. It is the dedicated sign-in
     page somebody was *sent*, so it is answered directly rather than with the
     pitch. See SignInPage.tsx.

     **And `/read/<slug>` is the second exception, since 2026-08-28.** An owner
     can mark a document world-readable, and from that moment a stranger at its
     address is somebody who may be entitled to it. So the gate no longer
     answers on the strength of "no session" alone: it asks. `ArticlePage`'s
     two-step does the asking, and `not-shared` still lands here — a stranger
     gets `LandingPage` exactly as they did before, which is why nothing above
     this line had to learn about sharing.
     docs/plans/260827ai-public-read-only-access.md § The seam. */
  if (!user) {
    if (route.kind === "login") return <SignInPage />;
    /* **Not the pitch, and not the consent page either: the sign-in page,
       told to come back here.** An AI app's sign-in sent this reader with an
       `authorization_id` that is the whole request, and the landing page's
       links would drop it. `/login?next=` carries the address, query and all,
       through SignInControls' one-shot store and back via `LeaveLogin`.
       OAuthConsentPage.tsx; docs/plans/261007p. */
    if (route.kind === "oauth-consent") return <SendToSignIn />;
    /* The Chrome extension's page, the same way: the capture waits in the
       extension for this tab, and signing in happens in this tab, so coming
       back here afterwards still finds it (AddFromExtension.tsx). */
    if (route.kind === "add-from-extension") return <SendToSignIn />;
    /* **The third exception, since 2026-09-02.** The privacy policy is for
       somebody deciding whether to sign in, so answering it with the pitch
       would be answering the one question the pitch is trying to get past.
       The landing page's footer links here. See PrivacyPage.tsx.

       **This branch has been written twice.** It first reached trunk inside a
       peer's commit that swept the working tree, and the tidy-up of that
       commit dropped it again as a half-finished hunk — reasonably, since
       nothing in App.tsx said it was one end of a feature whose other end was
       a whole page. Hence this paragraph. */
    if (route.kind === "privacy") return <PrivacyPage />;
    /* The fourth, since 2026-09-03, for the same reason as the third: the
       landing page's "everything it does" link has to land somewhere a
       stranger can read. */
    if (route.kind === "features") return <FeaturesPage signedIn={false} />;
    /* **The one page here whose reader may want nothing from us at all** — an
       author who found their own writing on `/read/public`. Every other page in
       this branch is reachable signed out because a stranger is deciding
       whether to sign up; this one is reachable signed out because that reader
       will never sign up, and a page they cannot open is a page that does not
       exist. router.ts § `public-sharing`. */
    if (route.kind === "public-sharing") return <PublicReadableSharingPage signedIn={false} />;
    /* The fifth, and the least arguable of them: a price somebody has to sign
       up to read is the thing people complain about, and this is the page one
       person sends another. */
    /* `readerId={null}` is what stops the page asking `/api/billing/usage` who
       this is — a 401 on the one page a stranger is most likely to be sent, for
       a line that is not about them. PricingPage.tsx § which plan. */
    if (route.kind === "pricing") return <PricingPage readerId={null} />;
    /* Since 2026-09-05, and the least arguable exception of all of them: a page
       whose whole subject is how to reach us is no use to somebody who cannot
       reach it. Bare, like `PrivacyPage` above — signed out there is no shelf
       for a corner logo to link at. ContactPage.tsx.

       Deliberately not numbered: the two comments below say "sixth" and
       "seventh", and they mean the order those branches were *written* rather
       than their order in this list. Renumbering them for an insertion would
       make three comments say something none of them was claiming. */
    if (route.kind === "contact") return <ContactPage />;
    /* Since 2026-09-06, and closer to `contact` than to any of the pages
       above it: a changelog is a page somebody is *sent*, not one they browse
       to, and it is about the product rather than about their account, so
       there is nothing behind it an account would change. Bare, like every
       other page in this branch — no shelf to send a stranger back to.
       Lazy for the reason `design` is below: the parsed file is 210 KB.
       LazyPage.tsx. */
    if (route.kind === "changelog") return <LazyPage load={loadChangelog} routeKey="changelog" />;
    /* Since 2026-10-02, for the changelog's reason and more so: Help is the
       page we send somebody to — `/help/spine` in an answer to a question —
       and a stranger who has not signed up is the reader with most to learn
       from it. Bare and lazy, like the changelog above. help/HelpPage.tsx.

       **One `routeKey` for every page of Help, on purpose**, here and in the
       signed-in arm: the page is not remounted from one to the next, so the
       search box keeps its words, and its arrival effect is keyed on the page
       instead (help/HelpPage.tsx § Arriving). */
    if (route.kind === "help") return <LazyPage load={loadHelp} routeKey="help" />;
    /* Since 2026-09-07, and signed out for a stronger reason than any of them:
       somebody deciding whether to trust us with what they read is exactly the
       person who wants to know the code is public, and they have not signed up
       yet. Not lazy — it is four paragraphs, not 210 KB. OpenSourcePage.tsx. */
    if (route.kind === "opensource") return <OpenSourcePage />;
    /* **The sixth, since 2026-09-03, and the only one that is not a page
       somebody was sent.** A stranger at an address nobody minted is exactly
       the reader this gate's default fails: the pitch at `/asdf` is a plausible
       page for an address that means nothing, which is the silence the 404 page
       exists to break — and it is worse signed out than signed in, because a
       stranger has no corner logo and no shelf to notice they are not on.
       Bare, like `PrivacyPage` above: `NotFoundPage` draws its own way home.
       docs/plans/260903j-not-found-page.md. */
    if (route.kind === "not-found") return <NotFoundPage signedIn={false} />;
    /* **The seventh, and the only one that is somebody else's articles.**
       `/read/public` lists every article anybody has shared — reachable signed
       out for the same reason `/features` and `/pricing` are, and rather more
       so: it is the page Greg asked for *"to showcase what Spideryarn is capable
       of"*, so a stranger is exactly who it is for. Bare, like the two above it
       and for the same reason: signed out there is no shelf for a corner logo to
       link at, and the page carries `SiteNav` of its own. The edge answers 200
       for this address now, so the status and the page agree.
       PublicLibraryPage.tsx. */
    if (route.kind === "public-library") return <PublicLibraryPage signedIn={false} />;
    if (route.kind !== "read") return <LandingPage />;
    return <ArticlePage slug={route.slug} view={route.view} readerId={null} />;
  }

  /* **Everything below this line is a signed-in reader, and that is the whole
     visibility rule for the Feedback button** — written here, next to the gate
     that decides everything else about being signed in, rather than as a
     condition inside the button.

     A stranger reading a shared article has nowhere for a report to go: the row
     is owner-scoped, and `POST /api/feedback` answers them 401 whatever the
     client draws. **A hidden button is not a gate**, so both halves are tested
     rather than only the visible one — GPT Sol asked for that, and it is the
     difference between a rule and an appearance. See FeedbackButton.tsx and
     docs/project/feedback.md.

     **The one line is now the host's mount point rather than the button's**,
     since 2026-09-06. `FeedbackHost` holds the `open` state and the dialog and
     wraps every signed-in page, so no navigation can destroy a half-written
     report; the buttons that open it are placed where each page wants one. The
     rule is unchanged and it now reaches further than a mount site can see: a
     trigger with no host above it renders nothing, so the branches below that
     draw one unconditionally are still drawing nothing for a stranger.

     **And it stops covering `read`**, which is the route whose corners moved
     into the bottom bar. The reading view, the metadata page (and the thread's page until 2026-09-29) and
     the three visitor stand-ins all mount a `Dock` and draw the trigger there
     (Dock.tsx). `ArticlePage`'s four branches that have no `Dock` — loading,
     error, not-shared and reauth-required — each draw the corner trigger
     themselves, so nothing that has one today loses it.

     **And every page that draws the shelf, since 2026-09-08**, for the same
     reason one route further down. The shelf draws its own trigger in its
     masthead row, beside `Profile` and `Admin` (Library.tsx), because a fixed
     corner button next to a cluster of identically-styled chrome is a second
     top-right rather than the page's one — Greg reported the corner button as
     missing while looking straight at it, SPIDERYARN-READING2-2C.
     `FEEDBACK_SHAPE.masthead` in FeedbackButton.tsx carries the whole story,
     and docs/plans/260908e-feedback-button-in-the-shelf-masthead.md the
     reasoning.

     **`drawsShelf` and not `route.kind !== "library"`, and that distinction was
     bought.** The shelf has two ways in — its own address, and an
     administrator's address opened by somebody who is not the administrator —
     so a route-only test drew both triggers on `/design` and `/admin` for an
     ordinary reader. See `drawsShelf` above, which has the whole story; the
     short version is that this condition has to ask what *page* is on screen,
     and that depends on who is reading.

     **All three exclusions are written here rather than in the pages that
     replace them**, so that "which page draws the corner one" is a single expression
     somebody can read, instead of a rule you can only reconstruct by opening
     four files. What stops the two halves drifting into none-at-all or two-at-
     once is tests/dock-corner-controls.test.tsx, which walks the routes and
     counts — including, since the bug above, the two addresses that reach the
     shelf sideways. */
  /* **No Feedback at all in a tab viewing as another reader** (plan 261019n
     § Part 3, Client 3): a report filed there would be filed as the
     administrator about a page that is not theirs, with the subject's screen
     in its screenshot. No host means every trigger below draws nothing — the
     same rule that hides it from a stranger. */
  if (viewAsNonce() !== null)
    return (
      <SignedInReader.Provider value={user.id}>
        <SignedInShell.Provider value={true}>
          <SignedIn route={route} user={user} addVisit={addVisit} />
        </SignedInShell.Provider>
      </SignedInReader.Provider>
    );
  return (
    /* Who everything below was drawn for, so a write any of it makes late (an
       unmount, an idle save, `pagehide`, a recording still draining) can name
       its reader: lib/made-for.ts, plan 261006f § Stage 2. **Outside
       `FeedbackHost`**, which draws the Feedback dialog itself, beside its
       children: inside it, the pages had a reader and the dialog had none
       (tests/feedback-dialog-has-its-reader.test.tsx). */
    <SignedInReader.Provider value={user.id}>
      <FeedbackHost readerId={user.id}>
        {/* What tells a page's `HomeLink` that the corner logo is beside it, so
            it draws no second way home — BackLink.tsx § `SignedInShell`. */}
        <SignedInShell.Provider value={true}>
          <SignedIn route={route} user={user} addVisit={addVisit} />
        </SignedInShell.Provider>
        {drawsCornerFeedback(route, user) && <FeedbackTrigger variant="corner" />}
      </FeedbackHost>
    </SignedInReader.Provider>
  );
}
/**
 * The pages a signed-in reader can be on.
 *
 * Split out of `App` so that the Feedback button has somewhere to be mounted
 * **once**. Every branch here is an early `return`, so before this split there
 * was no point in the signed-in tree that ran on every page — the same shape
 * that had `useJobs` driving imports only on the pages that happened to mount
 * it (see `useJobSession` above). One wrapper, one button, one rule.
 */
/**
 * Signed in at `/login`: go where the sign-in page remembered, or the shelf.
 *
 * **The pathname check is for StrictMode**, which runs this effect twice: the
 * first run takes the destination and navigates, and the second must not then
 * send the reader on to the shelf over the top of it.
 */
function LeaveLogin() {
  useEffect(() => {
    if (parseRoute(location.pathname).kind !== "login") return;
    navigate(takeReturn(CALLBACK_HREF) ?? LIBRARY_HREF, { replace: true });
  }, []);
  return null;
}

/**
 * A signed-out reader at an address that must survive signing in: off to
 * `/login`, with that address as `next`. `replace`, as `LeaveLogin` does, so
 * Back does not land on a page that bounces straight on again.
 */
function SendToSignIn() {
  useEffect(() => {
    /* StrictMode runs this twice, and the second run is already on `/login`:
       sending that address as `next` would lose the one that mattered. */
    const kind = parseRoute(location.pathname).kind;
    if (kind !== "oauth-consent" && kind !== "add-from-extension") return;
    navigate(loginHref({ next: `${location.pathname}${location.search}` }), { replace: true });
  }, []);
  return null;
}

function SignedIn({
  route,
  user,
  addVisit,
}: {
  /* **Not `Route`, and the compiler is the reason.** `App` answers `callback`
     before the gate above — it has to, because the reader coming back from an
     auth redirect is by definition not signed in yet — so it cannot reach here.
     Saying that in the type rather than in a comment means the last branch below
     narrows to `read` on its own, instead of needing a `kind === "callback"`
     arm that nothing can ever run. */
  route: Exclude<Route, { kind: "callback" }>;
  user: User;
  /** `App`'s add visit: who an `/add/` address is running for, or that it has been stopped. */
  addVisit: AddVisit | null;
}) {
  const viewAsSession = useViewAsState();
  const viewAsHasEnded = useSyncExternalStore(onViewAsEnd, viewAsEnded, viewAsEnded);
  /* **The administrator's pages, refused before the branch chain rather than
     inside it — and this is a courtesy, not a gate.**

     `adminOnly` (router.ts) is one exhaustive map of route kinds, and it is
     consulted here once, above everything, for the same reason the server's own
     check sits above its route table (src/routes.ts): a check inside a branch
     has to be *remembered* by whoever adds the next page. `/design` is the
     proof — it moved onto the `/admin` index on 2026-09-05 and stayed open to
     everybody, because the `if` was in the `admin` arm.

     **Nothing is hidden by it.** These components are absent from the initial
     reader download since 2026-09-05 (LazyPage.tsx), but their chunks are
     public assets served to anyone who requests them, and the SPA rewrite
     answers 200 at these addresses whoever asks; `/design` reads no data at
     all, so there is nothing behind it to refuse either. **An unloaded chunk is
     not a boundary**: the only refusal that counts is the server's on
     `/api/admin/`, which would turn down a hand-written `fetch` from any of
     these pages just the same. src/admin.ts § the two halves.

     **The shelf, and deliberately not the 404 page** that arrived on 2026-09-03
     for every address nobody minted (NotFoundPage.tsx). Same reason
     docs/project/admin.md gives for the server answering 403 rather than 404:
     these pages exist, visibly, and their code is there for anybody who asks,
     so pretending the address means nothing buys nothing and costs a true
     sentence.

     `key` for the same reason the shelf below carries one — this is the same
     component, reached a different way. */
  /* **A tab viewing as another reader draws three pages and no others**, and
     this is the one place that decides it, above every branch for the reason
     the administrator's check below gives: a check inside a branch has to be
     remembered by whoever adds the next page. router.ts § `VIEW_AS_ALLOWED`,
     exhaustive over route kinds; plan 261019n § round 1, F3. Above
     `drawsShelf` too, so `/admin` is "not available" here rather than the
     shelf. */
  if (viewAsNonce() !== null && (viewAsHasEnded || viewAsSession.kind !== "live")) {
    return (
      <main className="tw:mx-auto tw:max-w-xl tw:px-6 tw:pt-[calc(3.5rem_+_var(--safe-top))] tw:font-sans tw:text-sm">
        <p>{viewAsHasEnded ? "This view has ended." : "Checking whose account this is…"}</p>
      </main>
    );
  }
  if (viewAsNonce() !== null && !allowedWhileViewingAs(route)) {
    return (
      <>
        <HomeLogo />
        <NotWhileViewingAs />
      </>
    );
  }
  if (drawsShelf(route, user)) return <Library key={user.id} readerId={user.id} />;

  /* The shelf is home, so it gets no way-home logo — a link to the page you
     are already on is a dead control, and Library.tsx names the app in its own
     `<h1>` anyway. Elsewhere, the page's own bar carries it when there is one;
     standalone pages get the corner. See HomeLogo.tsx.

     Since 2026-09-08 that `<h1>` has the spider drawn beside it, so the shelf
     is no longer the one page with a wordmark and no mark. It is an `<img>` in
     Library.tsx's own header rather than this component: what the shelf does
     not want is the *link*, not the glyph. */
  /* **`key`, and it is the account switch rather than a hint to React.** A
     direct A→B sign-in keeps this element in the same place in the tree, so
     without a key React reuses the instance and `useShelf`'s state — the shelf,
     the Undo strip's title, an open rename — survives into the new reader's
     first commit. The hook clears all of it, but a passive effect runs *after*
     that commit, so there is a frame with A's articles under B's session. The
     key removes the frame by removing the instance. GPT Sol's review of
     docs/plans/260903g-faster-shelf-load-and-tidier-homepage-controls.md
     § Stage 5, 2026-09-03. */
  /* The shelf proper. `drawsShelf` above has already answered the sideways way
     in, so this is the address itself. */
  if (route.kind === "library") return <Library key={user.id} readerId={user.id} />;
  /* **An add address another reader was already adding at is stopped**, and
     stays stopped until it is left (add-visit.ts, AddStopped.tsx). Anything
     but a running visit draws the page that posts nothing: `App` always has a
     visit for a signed-in reader at one of these addresses, and if it ever
     did not, starting an import is the wrong way to be wrong. */
  if (
    (route.kind === "add" || route.kind === "add-upload" || route.kind === "add-from-extension") &&
    addVisit?.kind !== "running"
  )
    return (
      <>
        <HomeLogo />
        <AddStopped />
      </>
    );
  // The corner logo, because this is not home and the reader may have arrived
  // straight here from a bookmarklet with no shelf behind them.
  if (route.kind === "add")
    return (
      <>
        <HomeLogo />
        {/* **`key`, for the reason the shelf above carries one**: the page
            holds one reader's typed purpose, their High-powered tick and the
            job they are watching, and removing the instance is what removes
            all of it. A visit is stopped before another reader can reach this
            line, so the key is the second lock and not the first.

            `readerId`: every request the page makes names the reader it was
            made for (AddPage.tsx § `readerId`). */}
        <AddPage key={user.id} source={{ kind: "url", url: route.url }} readerId={user.id} />
      </>
    );
  /* The same page, given a file that is already in the object store rather than
     an address to fetch. See AddSource in AddPage.tsx for why it is one
     component and not two. */
  if (route.kind === "add-upload")
    return (
      <>
        <HomeLogo />
        <AddPage
          key={user.id}
          source={{ kind: "upload", uploadId: route.uploadId }}
          readerId={user.id}
        />
      </>
    );
  /* Keyed on the reader for the reason the add page is: it holds one reader's
     captured page until it is sent. */
  if (route.kind === "add-from-extension")
    return (
      <>
        <HomeLogo />
        <AddFromExtension key={user.id} readerId={user.id} />
      </>
    );
  if (route.kind === "design")
    return (
      <>
        <HomeLogo />
        <LazyPage load={loadDesign} routeKey="design" />
      </>
    );
  // Signed in, the policy gets the corner logo like every other standalone
  // page. Signed out it is rendered bare, above — there is no shelf to go back
  // to and the logo would link at one.
  if (route.kind === "privacy")
    return (
      <>
        <HomeLogo />
        <PrivacyPage />
      </>
    );
  if (route.kind === "features")
    return (
      <>
        {/* No `HomeLogo`, since 2026-09-29: the page's own top bar carries the
            spider and the way home now, and the fixed corner copy sat on top
            of it (z-index 60 over the bar's 40) — two spiders, two animation
            hosts. GPT Sol, reviewing docs/plans/260929a-…, finding 1. */}
        {/* **`signedIn` is what keeps the top bar honest here.** Before the
            dedicated sign-in page, omitting it drew *Sign in* → `/#sign-in`,
            and `/` is the shelf for this reader, which had no such panel: a
            link that visibly did nothing. GPT Sol, stage 2 code review of
            docs/plans/260904b-pricing-page-and-public-showcase.md, finding 1 —
            this half of it predates that stage. SiteBits.tsx § `signedIn`. */}
        <FeaturesPage signedIn />
      </>
    );
  /* Mounted signed in as well, for the owner half of its two readers: somebody
     weighing up the sharing switch is by definition signed in, and reaches this
     from `/privacy` or from the shelf. `signedIn` for the reason the line above
     it carries. */
  if (route.kind === "public-sharing")
    return (
      <>
        {/* No `HomeLogo`, since 2026-09-29: the page's own top bar carries the
            spider and the way home now, and the fixed corner copy sat on top
            of it (z-index 60 over the bar's 40) — two spiders, two animation
            hosts. GPT Sol, reviewing docs/plans/260929a-…, finding 1. */}
        <PublicReadableSharingPage signedIn />
      </>
    );
  if (route.kind === "contact")
    return (
      <>
        <HomeLogo />
        <ContactPage />
      </>
    );
  // Signed in, the corner logo like every other standalone page — there is a
  // shelf here for it to link at. See the signed-out branch above for why
  // `/changelog` is on this list at all.
  if (route.kind === "changelog")
    return (
      <>
        <HomeLogo />
        <LazyPage load={loadChangelog} routeKey="changelog" />
      </>
    );
  // The corner logo, as on `/changelog` above; see the signed-out branch for
  // why `/help` is reachable there too.
  if (route.kind === "help")
    return (
      <>
        <HomeLogo />
        <LazyPage load={loadHelp} routeKey="help" />
      </>
    );
  if (route.kind === "opensource")
    return (
      <>
        <HomeLogo />
        <OpenSourcePage />
      </>
    );
  if (route.kind === "pricing")
    return (
      <>
        {/* No `HomeLogo`, since 2026-09-29: the page's own top bar carries the
            spider and the way home now, and the fixed corner copy sat on top
            of it (z-index 60 over the bar's 40) — two spiders, two animation
            hosts. GPT Sol, reviewing docs/plans/260929a-…, finding 1. */}
        {/* **`key`, for the same reason the shelf above has one.** A direct A→B
            sign-in leaves the route alone, so without this React keeps the
            instance and `useBilling`'s one effect never re-runs — B would read
            A's tier and A's usage count. Keyed and identified, like `Library`.
            GPT Sol's review of this change, 2026-09-03. */}
        <PricingPage key={user.id} readerId={user.id} />
      </>
    );
  /* An address nobody minted, with the corner logo every other standalone page
     gets — signed in there *is* a shelf for it to link at, which is the same
     reason the privacy page is bare above and dressed here. NotFoundPage.tsx. */
  if (route.kind === "not-found")
    return (
      <>
        <HomeLogo />
        <NotFoundPage signedIn />
      </>
    );
  /* **The public shelf, signed in, and it is the same page a stranger gets.**
     That is the rule the whole public namespace follows and it is worth saying
     here rather than only in the component: identical bytes either way, and the
     only thing `signedIn` decides is whether the top bar offers a *Sign in*
     link that would go nowhere (SiteBits.tsx § `signedIn`). Its top bar is
     the way home, as on the other three pages that draw one. */
  if (route.kind === "public-library")
    return (
      <>
        {/* No `HomeLogo`, since 2026-09-29: the page's own top bar carries the
            spider and the way home now, and the fixed corner copy sat on top
            of it (z-index 60 over the bar's 40) — two spiders, two animation
            hosts. GPT Sol, reviewing docs/plans/260929a-…, finding 1. */}
        <PublicLibraryPage signedIn />
      </>
    );
  // Not under /read/, and so not inside `ArticlePage`'s shared shell: this page
  // has no article behind it. docs/project/reader-profile.md.
  if (route.kind === "profile")
    return (
      <>
        <HomeLogo />
        {/* **`key`, for the reason the shelf carries one.** The page holds one
            reader's *About you*, loaded and perhaps half edited, and nothing
            else unmounts it when another tab signs in as somebody else: it
            stayed in the box for the next reader, and its next save was to
            `/api/reader`, which is whoever the token says. Removing the
            instance removes the words; the unmount save names the reader it
            was mounted for (lib/made-for.ts), so it is not sent as the next.
            GPT Sol's review of plan 261006f, F3. */}
        <ProfilePage key={user.id} />
      </>
    );
  /* The administrator's pages. Whether this reader may see them was settled at
     the top of this function, by `adminOnly` — there is no second check here,
     deliberately, so that nobody reading this branch comes away thinking it is
     holding a door shut. */
  if (route.kind === "admin") {
    return (
      <>
        <HomeLogo />
        <LazyPage load={ADMIN_LOADERS[route.page]} routeKey={`admin:${route.page}`} />
      </>
    );
  }
  /* Signed in, and asking for the sign-in page. There is nothing to show — the
     gate above already returned `SignInPage` for everyone who needs it — so
     this is either somebody who has just signed in *on* it with a password, or
     somebody following a stale link. `replace`, because a Back button that
     returns you to a page that immediately bounces you again is a trap.

     **Where to: whatever the sign-in page remembered, taken once.** Since
     2026-10-01 the landing page and `/pricing` send a stranger here with
     `?next=` (docs/plans/261001m), and SignInControls writes that through
     `rememberReturn` when the reader submits. `takeReturn` reads it and forgets
     it, with its ten-minute expiry — so the URL's `next` is never obeyed on its
     own, and a signed-in visit to an old `/login?next=…` goes to the shelf
     (GPT Sol, plan review F1).

     In an effect, `LeaveLogin` below, since a navigation during render updates
     every route subscriber mid-render, which React warns about. */
  if (route.kind === "login") return <LeaveLogin />;
  /* An AI app asking to act as this reader. The corner logo like every other
     standalone page; OAuthConsentPage.tsx says what the page shows and why. */
  if (route.kind === "oauth-consent")
    return (
      <>
        <HomeLogo />
        <OAuthConsentPage key={user.id} />
      </>
    );

  /* No `HomeLogo` here any more, and that is not a tidy-up. `ArticlePage` can
     now end at `LandingPage` — a stranger following a link to a document that
     is not shared — and the landing page draws the wordmark itself, so a logo
     added by the caller would be a second one on top of it. The corner mark is
     inside `ArticlePage` instead, on every branch that is not the landing
     page. */
  return <ArticlePage slug={route.slug} view={route.view} readerId={user.id} />;
}
