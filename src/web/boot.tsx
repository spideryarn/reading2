/**
 * The page's entry point. Start Sentry first, then import the app.
 *
 * ## Why this file exists at all
 *
 * The obvious place to start Sentry is the first line of `main.tsx`, and that
 * is where the first version of this put it. It does not work, for a reason
 * that is easy to state and easy to miss:
 *
 * > All static imports — including `App` — evaluate **before** the first
 * > statement of the importing module runs.
 * >
 * > — GPT Sol's review, 2026-08-27
 *
 * `main.tsx` imports `App`, which imports most of the client. So a module that
 * throws while *evaluating* — a bad `import.meta.env` read at module scope, a
 * circular import resolving to `undefined`, a missing export after a rename —
 * takes the page down before `Sentry.init` has been reached. That is precisely
 * the blank-page failure this app has already had once in production
 * (`www.spideryarn.com`, 2026-08-26, `src/web/lib/supabase.ts` throwing at
 * module load because two build-time variables were unset). **The one failure
 * we most wanted reported was the one the obvious placement could never see.**
 *
 * A dynamic `import()` is the fix and the whole of it: it is evaluated when the
 * expression runs, not when this module is linked, so everything it pulls in is
 * inside `initClientMonitoring`'s reach — and inside the `catch` below.
 *
 * So: **nothing else may be statically imported here**, bar monitoring and
 * [boot-failure.ts](boot-failure.ts), which imports nothing itself. A
 * convenience import added later would quietly re-open the hole.
 */
import { type BootFailureKind, BOOT_RETRY_MS, bootStarted, handleBootFailure } from "./boot-failure.js";
import { captureClientFailure, initClientMonitoring } from "./monitoring.js";

initClientMonitoring();

const address = window.location.href;

/** The shell has no controls. A reload also ends View as, whose sessionStorage
 * only lives in this page (index.html, view-as-boot). */
function canReload(): boolean {
  const root = document.getElementById("root");
  return (
    window.location.href === address &&
    !document.documentElement.hasAttribute("data-view-as") &&
    root !== null &&
    !root.hasChildNodes() &&
    !document.querySelector("input, textarea, select, [contenteditable]")
  );
}

/** Only browser storage survives a reload. The accessor itself can throw. */
function note(): Storage | null {
  try {
    const storage = window.sessionStorage;
    return storage instanceof Storage ? storage : null;
  } catch {
    return null;
  }
}

/**
 * When the app never started, there is no React error boundary and the tab is
 * a blank coloured rectangle. Only fill an empty `#root`.
 *
 * The button is there because the app opened from a home-screen icon has no
 * reload of its own (LazyPage.tsx makes the same argument).
 */
function show(kind: BootFailureKind): void {
  const root = document.getElementById("root");
  if (!root || root.hasChildNodes()) return;
  /* `textContent`, never `innerHTML`. What is being written here is a string we
     chose, but this is the code path that runs when assumptions have already
     failed, and it is not the place to hand a parser anything. */
  root.textContent =
    kind === "threw"
      ? "Spideryarn couldn’t start. That’s a fault here, not anything you did. [boot]"
      : "Part of Spideryarn didn’t arrive, so it couldn’t start. That can happen when a connection drops. Reloading usually fixes it. [boot]";
  root.setAttribute("role", "alert");
  root.setAttribute("style", "max-width:32rem;margin:4rem auto;padding:0 1.5rem;text-align:center");
  const again = document.createElement("button");
  again.type = "button";
  again.textContent = "Reload";
  again.setAttribute("style", "display:block;margin:1rem auto;padding:0.4rem 1rem;font:inherit");
  again.addEventListener("click", () => window.location.reload());
  root.append(again);
}

/* `await` inside `try`, and not `import(…).then(started, failed)`. Vite rewrites
   a dynamic import to fetch the chunk's stylesheets first, and it carries a
   `.then` written straight onto the import *inside* that wrapper: a stylesheet
   that fails then rejects outside both callbacks, and the page stays blank. Seen
   in the built app, 2027-01-01. No unit test sees it, because none of them runs
   the build. */
async function boot(): Promise<void> {
  try {
    await import("./main.js");
  } catch (err: unknown) {
    handleBootFailure(err, {
      storage: note(),
      get online() {
        return navigator.onLine !== false;
      },
      canReload,
      automated: navigator.webdriver === true,
      reloadSoon: (run) => void setTimeout(run, BOOT_RETRY_MS),
      reload: () => window.location.reload(),
      /* Give each kind its own fingerprint. A failed download can leave a
         bare `TypeError` with no stack to tell it apart by. */
      report: (failure, { kind, retried, automated }) =>
        captureClientFailure(
          failure,
          { boundary: "boot", kind, retried, automated },
          { fingerprint: ["boot", kind] },
        ),
      show,
    });
    return;
  }
  bootStarted(note());
}

void boot();
