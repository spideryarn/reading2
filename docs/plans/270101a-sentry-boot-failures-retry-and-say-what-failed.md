# Sentry's four open errors: retry a failed first download, and stop a message travelling in the stack

> I saw a couple of Sentry errors for Spideryarn in my email. Can I double check that you have a
> regular scheduled script that checks every few hours and if it finds any new Sentry errors, that
> it notifies you to kick off a fix.
>
> — Greg, 2026-12-31

This is the first half: the four production errors open on 2027-01-01. The regular check is a
separate piece of work and waits for a read-only Sentry token.

## What the four are

| Issue | Seen | What it is |
|---|---|---|
| 2T, `TypeError`, no stack | 27 times since 9 Sep; 24 of the 25 events of the last 90 days at `boundary: boot` | `import("./main.js")` rejected because the script did not arrive. 22 of those 24 came from Singapore or mainland China |
| 2V, `Error`, one frame in the entry chunk | 41 times since 9 Sep | The same moment, one step earlier: Vite's preload helper (`Unable to preload CSS for …`) because the stylesheet did not arrive. Mostly Boardman, Ashburn, Falkenstein and Chennai |
| QR, `LabelsFailed` | once, 8 Dec | The model's label answer was malformed twice running, on one of Greg's imports |
| QS, `[ai-no-credit]` | once, 8 Dec, 32 seconds later, same article | The AI account was out of credit |

**How sure.** Sentry withholds both messages, so 2T and 2V are read from their shape. A browser's
failed module load can give a `TypeError` with no stack. The live entry chunk builds 2V's `Error`
in the preload helper. The places suggest crawlers in data centres more than readers. Nothing
recorded says so, which is why the report now carries `automated`.

QR and QS need no code: one-off, and each already says what happened. **But QR showed a leak.** Its
message was withheld, and its last line arrived anyway, as the *filename of a stack frame*. That line
was ours. The next one could quote an article.

## What changes

1. **A recognised download failure gets at most one reload**, a second later. The tab must be
   online, still on the same empty page, with a readable retry marker in browser `sessionStorage`.
   Check again when the timer fires. Skip View as because a reload ends the view. A successful
   import clears the marker.
2. **If the retry is skipped or fails**, the empty page tells the reader that part of Spideryarn
   didn't arrive and offers a Reload button.
3. **Other rejections** keep the original sentence and gain the button. The browser and Vite
   messages identify likely download failures. Code that throws the same words can look identical.
4. **Sentry gets one issue per kind** (`kind`: `script-download`, `css-download`, `threw`), with
   `retried` and `automated`. A failure the reload mended is not reported.
5. **Remove V8's message header** in `sanitise`. Keep the first frame in browsers that start
   with one. In `safeEvent`, check parsed frames against the original exception when available
   and keep source maps only for retained frames. The database wrapper's own copy of the stack
   uses the same function.

## Passed over

- **Importing again instead of reloading.** Simpler, but a browser may hand back the same failure for
  the same address, and it cannot mend a page whose files a deploy replaced.
- **`reloadIfStale`** (stale-shell.ts). It reloads only when a newer build is live, and it imports
   the app's own modules, which the entry file may not.
- **Ignoring these in Sentry.** A real reader with a bad connection sees the same dead page.
- **Sending the user agent** to tell crawlers apart. More about the reader than the question needs.

The entry point awaits the import inside `try` so a stylesheet failure in Vite's wrapper reaches
the same catch as a script failure.

## Checked

`tests/boot-failure.test.ts`, `tests/monitoring-scrub.test.ts` (red first: the message's later lines
survived), and the built app in a real browser with the download blocked once, and blocked always.
