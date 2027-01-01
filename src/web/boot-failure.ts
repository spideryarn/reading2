/**
 * What the page does when the app never started. The half of
 * [boot.tsx](boot.tsx) that is a decision, kept apart so
 * tests/boot-failure.test.ts can drive it with no browser.
 *
 * **This file imports nothing, and must go on importing nothing.** boot.tsx
 * imports it statically, so anything it pulled in would be evaluated before
 * Sentry has started: the hole boot.tsx exists to close.
 *
 * Two different things end in `import("./main.js")` rejecting. Until
 * 2027-01-01 both got the same sentence and the same boundary tag:
 *
 * - **A file did not arrive.** A dropped connection, a blocked request, or a
 *   deploy that replaced the hashed files under a stale copy of the page. Not
 *   necessarily a bug in the code. A reload can mend it.
 * - **The code arrived and threw.** A reload fetches the same code and throws
 *   again, so there is none, and this is the report worth waking up for.
 *
 * docs/postmortems/270101b-a-failed-first-download-was-final-and-looked-like-a-crash.md.
 */

export type BootFailureKind = "script-download" | "css-download" | "threw";

/** Set for the one reload, and cleared once the app starts (`bootStarted`). */
export const BOOT_RETRIED_KEY = "spy.boot-retried";

/** Give a connection that blinked a second to come back. */
export const BOOT_RETRY_MS = 1000;

/**
 * The browsers' own words for a module that did not arrive, in order: Chromium,
 * Firefox, Safari. None of them gives it a class or a code of its own; it is a
 * bare `TypeError`, exactly like a bug.
 */
const SCRIPT_DOWNLOAD =
  /^(Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed)/i;
/** Vite's, from its preload helper, which fetches a chunk's stylesheets first. */
const CSS_DOWNLOAD = /^Unable to preload CSS for /;

export function bootFailureKind(err: unknown): BootFailureKind {
  try {
    if (!(err instanceof Error)) return "threw";
    if (SCRIPT_DOWNLOAD.test(err.message)) return "script-download";
    if (CSS_DOWNLOAD.test(err.message)) return "css-download";
  } catch {
    /* A `message` that throws when read. Whatever that is, it is not a download. */
  }
  return "threw";
}

type Note = Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;

export interface BootDeps {
  /** `sessionStorage`, or `null` where the browser refuses it. */
  storage: Note;
  online: boolean;
  /** Still on the same empty page, with no view to lose. */
  canReload: () => boolean;
  /** `navigator.webdriver`: the browser says a program is driving it. */
  automated: boolean;
  reloadSoon: (run: () => void) => void;
  reload: () => void;
  report: (
    err: unknown,
    what: { kind: BootFailureKind; retried: boolean; automated: boolean },
  ) => void;
  show: (kind: BootFailureKind) => void;
}

function alreadyRetried(storage: Note): boolean | null {
  try {
    return storage === null ? null : storage.getItem(BOOT_RETRIED_KEY) === "1";
  } catch {
    return null;
  }
}

/** Written before the reload, and read back: with no note there is no reload. */
function claimRetry(storage: NonNullable<Note>): boolean {
  try {
    storage.setItem(BOOT_RETRIED_KEY, "1");
  } catch {
    return false;
  }
  return alreadyRetried(storage) === true;
}

/**
 * A failure a reload mended is not reported: nobody was stopped. One that is
 * still there after it is, with `retried: true`.
 */
export function handleBootFailure(err: unknown, deps: BootDeps): void {
  const kind = bootFailureKind(err);
  const retried = alreadyRetried(deps.storage);
  function stop(): void {
    deps.report(err, { kind, retried: retried === true, automated: deps.automated });
    deps.show(kind);
  }
  /* A failed read is no permission to overwrite a marker. Check the page and
     the marker again after the delay, before actually leaving the page. */
  if (
    kind !== "threw" &&
    deps.online &&
    retried === false &&
    deps.storage &&
    deps.canReload() &&
    claimRetry(deps.storage)
  ) {
    deps.reloadSoon(() => {
      if (deps.online && deps.canReload() && alreadyRetried(deps.storage) === true) deps.reload();
      else stop();
    });
    return;
  }
  stop();
}

/** The app is up, so a later failure in this tab may have its own one reload. */
export function bootStarted(storage: Note): void {
  try {
    storage?.removeItem(BOOT_RETRIED_KEY);
  } catch {
    /* Nothing to clear if it cannot be reached. */
  }
}
