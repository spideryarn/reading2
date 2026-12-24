/**
 * A Playwright browser that is **signed in**, with no human anywhere in it.
 *
 *     npx tsx scripts/browser-sign-in.ts                     # prove it works
 *     npx tsx scripts/browser-sign-in.ts --at /?at=spya-k6fpme --shot /tmp/x.png
 *     npx tsx scripts/browser-sign-in.ts --as second         # the second reader, not an administrator
 *
 * ## Why this exists
 *
 * Every route past the gate needs a session (src/auth.ts), so a fresh browser on
 * the remote box can look at the landing page and nothing else. That is most of
 * what browser testing is for, and it is written into
 * docs/project/browser-testing-playwright.md as the thing that page could not
 * check.
 *
 * The credential was already there. `npm run db:seed-owner` has written a
 * password-holding `dev-admin@spideryarn.local` since 2026-08-31, generated per machine
 * into `~/.config/spideryarn/local-admin-password`
 * (docs/plans/260831ab-seed-local-admin-user-for-remote-box.md). No Google, no
 * dashboard, no human. Nothing knew how to hand it to a browser; this does.
 *
 * ## It types into the real form, and that is a choice
 *
 * Three shortcuts exist and each was rejected for a reason worth keeping:
 *
 * - **Write the session into `localStorage`.** The SDK's storage shape is a
 *   private detail that has changed between versions, so guessing it gives you a
 *   browser that looks signed in to us and is signed out to the app — the
 *   silent-success pattern with a login on it. scripts/seed-local-session.ts
 *   wrote this down first.
 * - **Call `supabase.auth.signInWithPassword` inside the page**, reaching the
 *   app's own client through `import('/src/web/lib/supabase.ts')` as
 *   scripts/measure-cpu.ts does. It works, and only against the Vite dev server,
 *   which serves modules by source path. A built bundle has no such path.
 * - **A magic link and `verifyOtp`**, which is what measure-cpu.ts uses because
 *   it drives a Chrome it did not launch and had no password at the time. It
 *   needs the service-role key; this needs nothing privileged at all.
 *
 * Filling the form costs about a second more than any of them and exercises the
 * path a person uses, so a broken sign-in screen fails here rather than in front
 * of Greg.
 *
 * ## The evidence is a 200 from the server, not a rendered page
 *
 * `signIn` waits for `GET /api/library` to answer 200. A form that submitted, a
 * spinner that appeared, even a shelf heading — all of those are things the
 * client draws, and the client draws most of them whether or not the gate
 * accepted anything. The one fact worth waiting for is that the server took the
 * token. docs/reusable/silent-success.md.
 *
 * **And a 200 does not say whose session it is**, which is the half the first
 * version of this file got wrong: it printed "signed in as" the seeded account
 * while having observed only that *some* accepted token reached the library
 * route. `/api/library` answers 200 for any authenticated user. GPT Sol, on the
 * built code, 2026-09-01.
 *
 * So both halves are asserted, independently:
 *
 * - **Who.** The password grant's own response is captured and its access
 *   token's `sub` compared with `ADMIN_USER_ID_LOCAL`. That is a *decode*, not a
 *   verification, and src/auth.ts is emphatic that decoding a token is never
 *   authentication — correctly, because there the token is a stranger's claim.
 *   Here it is the answer to a password *we* just supplied, and the question is
 *   "which account did I get", not "should this person be let in".
 *   `signInAs` in scripts/db-seed-owner.ts reads it the same way for the same
 *   reason.
 * - **What.** The library response is parsed, and has to be JSON carrying an
 *   `articles` array. A status alone would be satisfied by an HTML fallback.
 */
import { existsSync } from "node:fs";
import { homedir, platform } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Browser, BrowserContext, Page, Response } from "playwright-core";

import { ADMIN_USER_ID_LOCAL } from "../src/admin.js";
import { isMain } from "../src/is-main.js";
import { readAdminCredentials, SECOND_READER_EMAIL_LOCAL, SECOND_READER_ID_LOCAL } from "./seed-accounts.js";
import { inLinkedWorktree, PRIMARY_PORT } from "./worktree-port.js";

/** This file's own directory — see `baseUrl`, which must not trust `cwd`. */
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * System Chrome, named explicitly, because a bare `chromium.launch()` asks for
 * Playwright's own bundled build and provisioning no longer downloads it —
 * docs/project/browser-control.md § On the remote box.
 *
 * Two defaults rather than one so this is runnable on the laptop too, even
 * though the laptop's answer for browser work is the Claude-in-Chrome extension.
 * `SPIDERYARN_CHROME` overrides both.
 */
const CHROME_BY_PLATFORM: Readonly<Record<string, string>> = {
  linux: "/usr/bin/google-chrome-stable",
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
};

export function chromePath(): string {
  const named = process.env.SPIDERYARN_CHROME;
  if (named) return named;
  const guess = CHROME_BY_PLATFORM[platform()];
  if (guess && existsSync(guess)) return guess;
  throw new Error(
    `no Chrome found for platform ${platform()}${guess ? ` at ${guess}` : ""}.\n` +
      "  Set SPIDERYARN_CHROME to its path. On the box it is installed by\n" +
      "  infra/hetzner/provision.sh; see docs/project/browser-control.md.",
  );
}

/**
 * Where the dev server is.
 *
 * **5273 is a default, not a promise.** `npm run dev` moves to 5274 without
 * saying much when another agent in this shared tree already holds the port, and
 * a check pointed at the wrong one fails in a way that reads as a broken app —
 * docs/project/browser-testing.md § and check the port, not just the server.
 *
 * ## In a worktree it refuses rather than defaulting
 *
 * 5273 is the **primary checkout's** port. A worktree that takes the default is
 * therefore testing the primary's dev server — someone else's code — and gets a
 * cheerful `ok` for it. Nothing about the number says whose tree it is, so the
 * mistake is unobservable in the output; measured on 2026-09-02, *no* worktree
 * on this box was running a dev server at all, so every browser check run from
 * one had exercised none of its own changes.
 *
 * Refusing rather than warning, because the reader of this line is an agent
 * moving quickly, and a warning above a success line is still a success line.
 * The precedent is `parseDevPortEnv` in scripts/worktree-port.ts, which throws
 * on a set-but-unusable port rather than falling back to a working default.
 *
 * Auto-detecting the worktree's own port would be better and cannot be done
 * honestly yet: the port is allocated dynamically by vite with nothing recording
 * it, so a probe can find *a* server but never *your* server. The identity
 * endpoint that would fix that is item 4 of docs/plans/260828r-worktrees.md and
 * is unbuilt. When it lands, this should become detection instead of refusal.
 */
export function baseUrl(from: string = SCRIPT_DIR): string {
  const set = process.env.SPIDERYARN_BASE_URL;
  if (set !== undefined && set !== "") return set;

  /* Asked of **this file's** directory, not the process's cwd. cwd can be
     anywhere — a library consumer, a test runner, `/` — and a cwd git cannot
     place used to leave `linked` false and hand back the primary's port, which
     is the exact silent success this guard exists to stop (GPT Sol, finding 2).
     Where the script lives is what decides which checkout it belongs to. */
  let linked: boolean;
  try {
    linked = inLinkedWorktree(from);
  } catch (err) {
    throw new Error(
      `cannot tell which checkout ${from} belongs to, so refusing to guess a dev server.\n` +
        `  ${(err as Error).message}\n` +
        "  Name it explicitly: SPIDERYARN_BASE_URL=http://localhost:<port>",
    );
  }
  if (linked) {
    throw new Error(
      `refusing to default to http://localhost:${PRIMARY_PORT} from inside a worktree.\n` +
        `  ${PRIMARY_PORT} is the PRIMARY checkout's dev server, so this would test somebody\n` +
        "  else's code and call it ok. Start your own and point at it:\n" +
        "\n" +
        "      npm run dev                     # in this worktree; it prints the port it took\n" +
        "      SPIDERYARN_BASE_URL=http://localhost:<port> npx tsx scripts/browser-sign-in.ts\n" +
        "\n" +
        "  If you really do mean the primary's server, say so explicitly with the same\n" +
        `  variable: SPIDERYARN_BASE_URL=http://localhost:${PRIMARY_PORT}`,
    );
  }
  return `http://localhost:${PRIMARY_PORT}`;
}

/**
 * The seeded sign-in for this machine, or a thrown refusal that says what to run.
 *
 * `id` is the account this address is *supposed* to be on — a constant, not
 * something read back — so `signIn` can compare it against what actually came
 * back. `/api/admin/*` gates on this uuid rather than the address, and an
 * account holding the right email on the wrong id is a real failure with a silent
 * symptom (docs/postmortems/260828f-admin-id-was-the-local-one.md).
 */
export function devCredentials(
  home: string = homedir(),
  as: SeededReader = "admin",
): {
  email: string;
  password: string;
  id: string;
  /** A second address to try if the first is refused. See `AdminCredentials`. */
  alsoTry?: string | undefined;
} {
  const found = readAdminCredentials(home);
  if (!found.ok) throw new Error(found.why);
  /* The second reader shares the machine's password and has only ever had one
     address, so there is no recorded one to prefer and nothing else to try. */
  if (as === "second") {
    return { email: SECOND_READER_EMAIL_LOCAL, password: found.password, id: SECOND_READER_ID_LOCAL };
  }
  return { email: found.email, password: found.password, id: ADMIN_USER_ID_LOCAL, alsoTry: found.alsoTry };
}

/**
 * **Which of the two seeded accounts that sign in.** `admin` is
 * `dev-admin@spideryarn.local`, the default everywhere, so no caller from
 * before 2026-10-06 changes. `second` is `dev-reader-b@spideryarn.local`: an
 * ordinary reader, there so a check can be made as somebody who is not the
 * administrator, or as two readers in one browser profile
 * (scripts/seed-accounts.ts § `SECOND_READER_ID_LOCAL`).
 */
export type SeededReader = "admin" | "second";

/** `--as <who>`, or a refusal that names the two words. Absent is the administrator. */
export function parseSeededReader(value: string | undefined): SeededReader {
  if (value === undefined || value === "admin") return "admin";
  if (value === "second") return "second";
  throw new Error(`--as takes "admin" or "second", not ${JSON.stringify(value)}.`);
}

/**
 * The `sub` in a JWT's payload, or nothing.
 *
 * **A decode, and deliberately not a verification** — see the header. It is used
 * to answer "which account did the password I just typed get me", which is a
 * question about our own request, not a decision about a stranger's.
 */
export function subOf(accessToken: string): string | undefined {
  const payload = accessToken.split(".")[1];
  if (!payload) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      sub?: unknown;
    };
    return typeof claims.sub === "string" ? claims.sub : undefined;
  } catch {
    return undefined;
  }
}

export interface SignedIn {
  email: string;
  /** The `sub` the grant actually returned, checked against the constant. */
  id: string;
  /** How many articles the shelf came back with — evidence, and often the news. */
  articles: number;
  /** How long the whole sign-in took, so a run says something measurable. */
  ms: number;
}

/**
 * Sign this page in, and do not return until the server has agreed.
 *
 * Starts at `/login` rather than `/`: both render the same `SignInControls`, but
 * the landing page is a pitch with the form some way down it, and `/login` is
 * the short screen that exists precisely so somebody can be *sent* to it
 * (src/web/SignInPage.tsx). The email form is open on arrival — since the
 * sign-in page of its own (plan 261001m), there is no "or use an email address"
 * button to click first, and waiting on one timed out after 30s.
 *
 * **`{ as: "second" }` signs in as the second reader**, with the same two
 * proofs: the grant's `sub` is that reader's id, and `/api/library` answers
 * with a shelf. **The page must be signed out when this is called**: a
 * signed-in visit to `/login` is sent straight on to the shelf (App.tsx
 * § `LeaveLogin`), so there is no form to fill. To change reader in one
 * browser profile, call `signOut` first.
 */
export async function signIn(
  page: Page,
  base: string = baseUrl(),
  options: { as?: SeededReader } = {},
): Promise<SignedIn> {
  const { email, password, id, alsoTry } = devCredentials(homedir(), options.as ?? "admin");
  /* Try what this machine recorded, then the constant this checkout was built
     with. The recorded address is a hint, not an authority: it can be stale — a
     seed that renamed the row and could not write the file, or two seeds racing
     through a rename — and nothing here has the privileged access it would take
     to ask the database which is right. Trying both is what guarantees the file
     can never leave us worse off than the constant alone. GPT Sol, findings 1
     and 3. Only on a refusal, so the ordinary path is still one attempt. */
  const attempts = alsoTry === undefined ? [email] : [email, alsoTry];
  let refusal: Error | undefined;
  for (const [i, candidate] of attempts.entries()) {
    try {
      return await attemptSignIn(page, base, candidate, password, id);
    } catch (err) {
      refusal = err as Error;
      const isCredentialRefusal = /Invalid login credentials/i.test(refusal.message);
      if (!isCredentialRefusal || i === attempts.length - 1) throw refusal;
    }
  }
  /* Unreachable: the loop either returns or throws. */
  throw refusal ?? new Error("no sign-in was attempted");
}

async function attemptSignIn(
  page: Page,
  base: string,
  email: string,
  password: string,
  id: string,
): Promise<SignedIn> {
  const started = Date.now();

  await page.goto(new URL("/login", base).href, { waitUntil: "domcontentloaded" });
  await page.locator("#signin-email").fill(email);
  await page.locator("#signin-password").fill(password);

  /* Both armed BEFORE the click. Either can answer before an `await` on the
     click resolves, and a listener attached afterwards would wait 30s for a
     response that had already been and gone. */
  /* `grant_type=password`, not any `/auth/v1/token` call. A context with a
     persisted session refreshes on its own, and a refresh for the expected admin
     arriving alongside a password sign-in as somebody else would satisfy the id
     check below while leaving the page signed in as that somebody else.
     `signedInBrowser` makes a fresh context so it never saw this; exported
     `signIn(page)` takes whatever page it is handed. GPT Sol, finding 4. */
  const grant = page
    .waitForResponse(
      (r: Response) => {
        const u = new URL(r.url());
        return u.pathname.endsWith("/auth/v1/token") && u.searchParams.get("grant_type") === "password";
      },
      { timeout: 30_000 },
    )
    .then(async (r) => ({ status: r.status(), body: await r.text() }))
    .catch(() => undefined);
  const library = page
    .waitForResponse((r: Response) => new URL(r.url()).pathname === "/api/library", {
      timeout: 30_000,
    })
    /* Read the body here rather than after the race: a `Response` whose page has
       navigated on cannot always be read later. */
    .then(async (r) => ({ kind: "api" as const, status: r.status(), body: await r.text() }))
    /* Resolving rather than rejecting, so the race is decided by whichever
       *answers*, and the no-response case gets this file's message instead of
       Playwright's timeout — which says nothing about a sign-in. Sol's finding 6. */
    .catch(() => ({ kind: "never" as const, status: 0, body: "" }));

  /* The form's submit button, not a name match. By name, "Sign in with Google"
     contains "Sign in" (and navigates to Google, so this never returns), and
     since 261001m the Sign in / Create account switch above the form has a
     "Sign in" button of its own, so even an exact match finds two. */
  await page.locator('form:has(#signin-password) button[type="submit"]').click();

  /* The form's own error, raced against the success. Without this a wrong
     password is a 30-second wait whose message is about a response that never
     arrived, when the page has been saying `Invalid login credentials` in a
     `role="alert"` since the first second. */
  const failed = page
    .getByRole("alert")
    .first()
    .waitFor({ state: "visible", timeout: 30_000 })
    .then(async () => ({
      kind: "alert" as const,
      status: 0,
      body: await page.getByRole("alert").first().innerText(),
    }))
    .catch(() => ({ kind: "never" as const, status: 0, body: "" }));

  const outcome = await Promise.race([library, failed]);

  if (outcome.kind === "alert") {
    throw new Error(
      `sign-in was refused: ${outcome.body.trim()}\n` +
        `  as ${email} at ${base}\n` +
        "\n" +
        "  If that is `Invalid login credentials`, the likeliest cause is a checkout that\n" +
        "  is behind the trunk. The seeded account's address is a constant in this\n" +
        "  checkout's code, and it was renamed on 2026-09-02 — so a stale copy types an\n" +
        "  address the database no longer has. Bring the tree level and try again:\n" +
        "      git fetch origin dev && git merge origin/dev      # or: npm run worktree:setup\n" +
        "\n" +
        "  If the tree is already level, the account and the password file have drifted\n" +
        "  apart — run `npm run db:seed-owner` **from the primary checkout**, which sets it\n" +
        "  and says what it did. Not from a worktree: a stale one runs the seeding code of\n" +
        "  its own commit against the shared database, and re-creates whatever account that\n" +
        "  commit believed in.\n" +
        "\n" +
        "  If it mentions a rate limit, that is 30 sign-ins per five minutes on the local\n" +
        "  stack (supabase/config.toml). Wait five minutes; nothing here can hurry it.",
    );
  }
  if (outcome.kind === "never") {
    throw new Error(
      `no GET /api/library and no error on the page within 30s of submitting ${base}/login.\n` +
        "  Is the dev server the one you think? `npm run dev` moves to 5274 when another\n" +
        "  agent in this tree already holds 5273 — docs/project/browser-testing.md.",
    );
  }
  if (outcome.status !== 200) {
    throw new Error(
      `signed in, but GET /api/library answered ${outcome.status}.\n` +
        "  The form worked and the gate did not accept the session, which is the failure\n" +
        "  this check exists for. 401 → src/auth.ts; 503 → is SUPABASE_URL reachable?",
    );
  }

  /* **Not just a status.** A 200 carrying an HTML shell would satisfy the line
     above and mean nothing; this is the shape the shelf actually reads. */
  let articles: number;
  try {
    const shelf = JSON.parse(outcome.body) as { articles?: unknown };
    if (!Array.isArray(shelf.articles)) throw new Error("no `articles` array");
    articles = shelf.articles.length;
  } catch (err) {
    throw new Error(
      `GET /api/library answered 200 with something that is not the shelf: ` +
        `${err instanceof Error ? err.message : String(err)}.\n` +
        `  First 120 characters: ${JSON.stringify(outcome.body.slice(0, 120))}\n` +
        "  A 200 alone is satisfied by the dev server's SPA fallback, which is why this\n" +
        "  reads the body.",
    );
  }

  /* **And who.** See the header: `/api/library` is happy with anybody's session,
     so the identity comes from the grant we just made. */
  const token = await grant;
  if (token?.status !== 200) {
    throw new Error(
      `the shelf loaded, but the password grant itself was not seen (status ` +
        `${token?.status ?? "none"}), so who this session belongs to is unknown.\n` +
        "  Refusing to print an identity nothing observed.",
    );
  }
  const sub = subOf((JSON.parse(token.body) as { access_token?: string }).access_token ?? "");
  if (sub !== id) {
    throw new Error(
      `signed in as ${email}, but the token is for ${sub ?? "an account with no sub"}, not ${id}.\n` +
        "  Everything knows a seeded account by its id, not its address (src/admin.ts gates\n" +
        "  on it), so that session is not the account asked for however right the email\n" +
        "  looks. Run `npm run db:seed-owner`, which refuses and says what to do.",
    );
  }

  return { email, id, articles, ms: Date.now() - started };
}

/**
 * **Sign this page out the way a reader does**: the *Sign out* button on
 * `/profile`. For a check that changes reader in one browser profile, where
 * `signIn` alone cannot: see its last paragraph.
 *
 * Through the button rather than by clearing the SDK's storage key, for the
 * header's first reason, and because the button is the path with consequences
 * worth having in the check: it reloads the page, and it clears what a
 * deliberate sign-out clears (src/web/AccountSection.tsx). Everything else in
 * `localStorage` is left, which is the point of such a check.
 *
 * Does not return until the page is the signed-out landing page: the app
 * replaces the address with `/` itself, and the sign-in form there is the
 * evidence that no session is left.
 */
export async function signOut(page: Page, base: string = baseUrl()): Promise<void> {
  await page.goto(new URL("/profile", base).href, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 30_000 });
  await page.goto(new URL("/login", base).href, { waitUntil: "domcontentloaded" });
  await page.locator("#signin-email").waitFor({ state: "visible", timeout: 30_000 });
}

export interface SignedInBrowser {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  who: SignedIn;
}

export type Scrollbars = "classic" | "overlay";

/**
 * Headless system Chrome without Playwright's `--hide-scrollbars`. On the box
 * the default is classic scrollbars (15px); elsewhere the system preference
 * still applies. `"overlay"` requests Chrome's OverlayScrollbar feature.
 *
 * Playwright's own default is neither. It passes `--hide-scrollbars`, and beside
 * `html { scrollbar-gutter: stable }` (shell.css) that Chrome lays the page out
 * 15px narrower than the window while the root's `clientWidth` still reports the
 * full width. A check on 2026-12-24 took that for classic scrollbars:
 * docs/postmortems/261224j-an-empty-scrollbar-gutter-counted-as-page.md.
 */
export async function launchChrome(scrollbars: Scrollbars = "classic"): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  return chromium.launch({
    headless: true,
    executablePath: chromePath(),
    /* The box runs as an unprivileged user with no user namespaces to spare, so
       Chrome's own sandbox cannot start. scripts/remote-smoke-browser.mjs. */
    args: ["--no-sandbox", ...(scrollbars === "overlay" ? ["--enable-features=OverlayScrollbar"] : [])],
    ignoreDefaultArgs: ["--hide-scrollbars"],
  });
}

/**
 * Launch, sign in, hand back the page. The caller closes `browser`.
 *
 * A fresh `newContext` every time and no saved `storageState`: signing in takes
 * about a second and a half, and a cached session file is one more thing that
 * can be stale in a way that reads as a broken app. Add caching when something
 * shows it is needed.
 */
export async function signedInBrowser(options: {
  base?: string;
  viewport?: { width: number; height: number };
  /** Who to sign in as. The administrator unless said. */
  as?: SeededReader;
  /** `launchChrome`'s. Native scrollbars (classic on the box) unless said. */
  scrollbars?: Scrollbars;
} = {}): Promise<SignedInBrowser> {
  const browser = await launchChrome(options.scrollbars);
  try {
    const context = await browser.newContext({
      viewport: options.viewport ?? { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    const who = await signIn(page, options.base ?? baseUrl(), { as: options.as ?? "admin" });
    return { browser, context, page, who };
  } catch (err) {
    /* A leaked Chrome on a box running many agents is not a small mess, and the
       caller cannot close a browser it was never handed. */
    await browser.close().catch(() => {});
    throw err;
  }
}

const flag = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

/**
 * Open a page and say whether it is **the page you asked for**.
 *
 * The first version waited for `document.querySelector("main, aside")`, called
 * that "something only the real page has", and it is nothing of the kind: the
 * landing page, the library, the profile, the sign-in screen and `NotSharedPage`
 * all render a `<main>`. So `--at /read/not-a-real-article` printed `ok` next to
 * a page reading *Not shared*. GPT Sol's fourth finding, 2026-09-01, with the
 * command to reproduce it.
 *
 * What is checked instead is what the *server* said while the page loaded:
 *
 * - **no 401 or 403** on any `/api/` call — that is the signed-out shape, and it
 *   is also what a session belonging to somebody else looks like on somebody's
 *   article;
 * - **no other failure status either.** `--at /read/nothing-here` reaches
 *   `NotSharedPage`, which renders `<main>`, fetched `/api/jobs` perfectly
 *   happily, and 404ed only on the article — so "at least one 2xx" was still
 *   satisfied and the run still said `ok`. Measured after the first fix, which
 *   is why this rule is "nothing failed" rather than "something succeeded";
 * - **at least one 2xx** from `/api/`, so a page that fetched nothing at all is
 *   not mistaken for a page that loaded;
 * - **no sign-in field on screen**, which is the one client-side check worth
 *   having because it is precise rather than generic.
 *
 * Every `/api/` call it saw is printed either way, so a 404 that does not fail
 * the run is still in front of you.
 */
async function open(page: Page, target: string): Promise<string[]> {
  const seen: { path: string; status: number }[] = [];
  const listen = (response: Response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith("/api/")) seen.push({ path: pathname, status: response.status() });
  };
  page.on("response", listen);
  try {
    await page.goto(target, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("main, aside") !== null, undefined, {
      timeout: 30_000,
    });
    /* The app fetches after it mounts, so the landmark above can be on screen
       before any request has been answered. Wait for the network to settle
       rather than reading `seen` the moment the DOM appears. */
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});

    const calls = seen.map((r) => `${r.status} ${r.path}`);
    const refused = seen.filter((r) => r.status === 401 || r.status === 403);
    if (refused.length > 0) {
      throw new Error(
        `${target} was refused: ${refused.map((r) => `${r.status} ${r.path}`).join(", ")}\n` +
          "  The session is not signed in, or not signed in as whoever owns this.",
      );
    }
    const failed = seen.filter((r) => r.status >= 400);
    if (failed.length > 0) {
      throw new Error(
        `${target} loaded, but ${failed.length} of its api calls failed: ` +
          `${failed.map((r) => `${r.status} ${r.path}`).join(", ")}\n` +
          "  A 404 on the article is what a slug that does not exist looks like: the page\n" +
          "  still renders, as `Not shared`, with a `<main>` and a title.\n" +
          `  All ${calls.length} call(s): ${calls.join(", ")}`,
      );
    }
    if (!seen.some((r) => r.status >= 200 && r.status < 300)) {
      throw new Error(
        `${target} rendered without a single successful /api/ call.\n` +
          `  Saw: ${calls.length > 0 ? calls.join(", ") : "nothing at all"}\n` +
          "  The dev server answers 200 with the app shell for every path it does not know,\n" +
          "  so a page appearing is not the same as a page existing.",
      );
    }
    if ((await page.locator("#signin-email").count()) > 0) {
      throw new Error(`${target} is showing the sign-in form — the session did not survive.`);
    }
    return calls;
  } finally {
    page.off("response", listen);
  }
}

if (isMain(import.meta.url)) {
  const at = flag("at");
  const shot = flag("shot");
  let session: SignedInBrowser | undefined;
  /* `baseUrl()` refuses inside a worktree, and that refusal is a message worth
     reading rather than a stack trace. It is computed inside the try for that
     reason alone — every other failure already lands in the same handler. */
  let base = "(not resolved)";
  try {
    const as = parseSeededReader(flag("as"));
    base = flag("base") ?? baseUrl();
    session = await signedInBrowser({ base, as });
    const { page, who } = session;
    const lines = [
      `ok  signed in as ${who.email} (${who.id}) at ${base} in ${who.ms}ms, ` +
        `GET /api/library → 200 with ${who.articles} article(s)`,
    ];

    if (at) {
      const target = new URL(at, base).href;
      const calls = await open(page, target);
      lines.push(`    ${target} → ${JSON.stringify(await page.title())}`);
      lines.push(`    ${calls.length} api call(s): ${calls.join(", ") || "none"}`);
    }
    if (shot) {
      await page.screenshot({ path: shot, fullPage: false });
      lines.push(`    screenshot ${shot}`);
    }
    console.log(lines.join("\n"));
  } catch (err) {
    console.error(`FAIL ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  } finally {
    await session?.browser.close().catch(() => {});
  }
}
