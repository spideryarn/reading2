**Ship with fixes.** Items 1, 2 and 4 are worthwhile small changes. Tighten the transfer rules; defer item 5 rather than build a misleading receipt. I found no P0.

1. **P-F1 — P1: display text cannot establish an exact receipt.**  
   [Plan lines 66–68](/var/tmp/spideryarn-worktrees/gjd-remote-several-accounts/docs/plans/261228c-gjd-remote-look-files-both-ways-and-a-tell-that-explains-itself.md:66)

   **Failing input:** a recent user turn is longer than 2,000 characters, and its displayed prefix equals the complete message just sent. A comparison against `turn.text` can report a match for a different message.

   `/api/messages` uses `readRecentMessages`’s default **2,000-character cap**, while `checkText` accepts **4,000 characters**. The endpoint exposes `truncated` and `fullChars`; equality of `text` alone is insufficient. Conversely, an accepted 2,500-character message can never match its shortened display.

   **Smallest fix:** require an untruncated turn and compare the actual transmitted text. That includes the speaker prefix added by [`renderMessage`](/var/tmp/spideryarn-worktrees/gjd-remote-several-accounts/tools/fleet/actions.ts:573), not merely the CLI argument. Either support the full accepted length or explicitly exclude longer messages from receipt checking *before sending*.

2. **P-F2 — P1: “after the snapshot” does not identify this send.**  
   Same plan passage.

   **Failing input:** two identical messages. An earlier queued copy enters the transcript after the snapshot, while this invocation’s copy remains queued. The earlier copy satisfies every proposed condition: same conversation, same text, later timestamp.

   Using cached `collectedAt` makes the problem easier: an already-recorded message from the interval before the request can qualify. Using `servedAt` removes that particular window but does not solve the queued-copy case.

   **Smallest fix:** defer `--receipt` and use `look`. If retaining this limited feature, report only “matching text found in the recent transcript,” explicitly without attributing it to this send or claiming the agent read it. A receipt for this particular send needs correlation that this endpoint does not supply.

   The other suspected limitations mostly produce **honest uncertainty**, rather than false success:

   - The 12-turn limit and bounded transcript read can miss a delivered message.
   - Twenty seconds expiring says nothing about whether a queued message will arrive later.
   - `plainText` removes controls, but `checkText` already rejects those controls in valid `tell` messages. Do not normalize arbitrary historical text and call that byte-exact evidence.
   - Any timestamp comparison should use the box’s time, never the laptop’s clock.

3. **P-F3 — P1: the existing writer does not enforce the new relative-path boundary.**  
   [Plan line 40](/var/tmp/spideryarn-worktrees/gjd-remote-several-accounts/docs/plans/261228c-gjd-remote-look-files-both-ways-and-a-tell-that-explains-itself.md:40)

   **Failing input:** the verified checkout contains `link → /somewhere/else`, and the destination is `link/subdir/file.txt`. Lexically, it remains beneath the checkout. Physically, it escapes.

   [`remoteWriteScript`](/var/tmp/spideryarn-worktrees/gjd-remote-several-accounts/scripts/gjd-remote-upload.ts:150) checks only whether the **immediate parent** is a symlink. Here `link/subdir` is not itself a symlink, so that check passes. Its preceding `mkdir -p` can also create directories outside the checkout. Downloading through a symlink has the corresponding read-side problem.

   **Smallest fix:** explicitly require filesystem containment for repo-relative paths, before creating anything. Refusing symlink components below the verified checkout is a simple policy. Add this nested-symlink case; the existing immediate-parent test does not cover it.

4. **P-F4 — P1: plain `capture-pane -p` cannot fulfill `-n N`.**  
   [Plan lines 34–36](/var/tmp/spideryarn-worktrees/gjd-remote-several-accounts/docs/plans/261228c-gjd-remote-look-files-both-ways-and-a-tell-that-explains-itself.md:34)

   **Failing input:** a 24-line pane with substantial history, queried with the default 40 or `-n 100`. Plain capture returns only the visible pane; trimming or taking its last N lines cannot recover history.

   **Smallest fix:** specify a history-inclusive capture, such as `-S -N`, then remove trailing blank lines and take the final N lines. Validate N as a positive integer. This remains one capture and needs no attachment. I checked the installed manual without running tmux.

5. **P-F5 — P2: absolute destinations contradict the stated repo-verification rule.**  
   [Plan lines 40–50](/var/tmp/spideryarn-worktrees/gjd-remote-several-accounts/docs/plans/261228c-gjd-remote-look-files-both-ways-and-a-tell-that-explains-itself.md:40)

   **Conflicting input:** from repo A, upload a credential file using `--to /home/greg/code/B/uploads/file`. The absolute-path clause permits it without identity; the later “a path inside a repo needs that repo verified” clause forbids it.

   **Smallest fix:** choose one contract. For this single-user CLI, I favor the smaller one: repo-relative destinations require verification; an explicitly supplied absolute destination bypasses repo selection and is printed clearly. Document that exception rather than implementing a general search for which repository contains an arbitrary path. This is a design clarification, not a blocking security finding.

The checksum replacement itself looks sound. [`writeRemote`](/var/tmp/spideryarn-worktrees/gjd-remote-several-accounts/scripts/gjd-remote.ts:540) already converts strings into the exact UTF-8 buffer sent and preserves binary buffers. Hash that buffer for prompts, launch/setup scripts and provisioning; hash file bytes for streaming uploads. Preserve executable handling, status 17, cleanup and the existing internal callers’ overwrite defaults. SHA-256 does not need the byte-count check alongside it. For downloads, use Node’s filesystem operations on the Mac; the existing remote shell recipe uses GNU-only `ln -T`/`mv -T`.

My weighting of the five items:

| Item | Recommendation |
|---|---|
| Move diagnostic | **Keep.** Reuse the argv parser, describe launch identity without claiming it proves the current in-process conversation, and preserve the refusal. |
| `look` | **Keep**, with P-F4 fixed. Useful immediately, including when a receipt is uncertain. |
| Transfers | **Keep the basic streaming file transfer.** Folder handling deserves more weight because it was one of two real cases. A folder packaged and transferred as one archive, without automatic extraction, is a smaller useful option than recursive merging. A manual tar recipe is acceptable, but does not itself solve folder transfer. |
| `--join` | **Keep.** Explicitly opting into flattening is appropriately small. Preserve the remaining control-character and length checks. |
| `--receipt` | **Defer.** Reliable attribution costs more than the other additions; a display-text poll is too weak to justify its name. |

I changed no files and ran no tests or live-session commands. Concurrent edits appeared during review; the existing behavior above was assessed against the supplied base.

**Verdict: ship with fixes.**