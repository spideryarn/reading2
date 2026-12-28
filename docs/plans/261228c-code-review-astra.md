# Code review: files both ways, look, tell diagnostics, and brief carryover

Reviewed candidate `a01974e7decc20c4db284fb4246bd427793e5652`, parent `439a6c5e1`,
against [the plan](261228c-gjd-remote-look-files-both-ways-and-a-tell-that-explains-itself.md)
and [P-F1–P-F5](261228c-plan-review-astra.md). Fixes below are uncommitted in this worktree.
No live sessions, account state, or default-server commands were used. `scripts/overseer-needs.ts`
was not edited.

1. **C-F1 — P0, fixed: brief filename substitution can overwrite another brief.**
   Input: source `<old>-job-<old>.md`, with `<new>-job-<old>.md` already present. The
   unrestricted `replace(old, new)` changed the launch-name component, overwrote that other
   file, and never created a filename ending in the new conversation ID. `carryBrief` now
   preserves the prefix and replaces only the matched suffix. The regression in
   [claude-session-move.test.ts](../../tests/claude-session-move.test.ts), “changes only the
   brief's conversation suffix”, first failed with `original brief` where `another brief`
   should have remained; it now verifies both retained files and the correct new file.

2. **C-F2 — P0, fixed: brief absence checked before copying does not prevent replacement.**
   Input: another writer creates the destination between `readdirSync` and `copyFileSync`.
   The ordinary copy silently replaced it. `carryBrief` now uses `COPYFILE_EXCL` and reports
   failure before terminating Claude. The same test file's “refuses a brief destination created
   after the directory check” test first observed the competing bytes overwritten; it now
   asserts preserved contents, unchanged conversation metadata, and no termination.

3. **C-F3 — P1, fixed: a failed checkout resolution made containment accept everything.**
   Input: the checkout's parent disappears after verification but before the write. A failed
   `realpath(root)` inside shell command substitution became an empty string, turning the case
   pattern into `/*`. The generated writer printed the realpath error but exited zero and
   recreated the missing tree. `insideCheck` now requires both path resolutions to succeed,
   with an existing checkout (`realpath -e`). The red-first “checked checkout disappeared”
   regression in [gjd-remote-upload.test.ts](../../tests/gjd-remote-upload.test.ts) saw status
   zero before the fix and now confirms refusal without directory creation. The shared
   helper also protects the download probe.

4. **C-F4 — P1, fixed: a background helper could hide the useful Claude diagnostic.**
   Input: the expected conversation has no candidate; an earlier descendant is a headless
   Claude with an unsupported option, followed by a readable interactive Claude on another
   UUID. `claudeUnderPane` returned the unreadable helper immediately, naming the wrong
   process for the repair guidance. It now retains that candidate as a fallback and keeps
   looking for a readable interactive session. The red-first “earlier unreadable helper”
   regression in [fleet-steer.test.ts](../../tests/fleet-steer.test.ts) changed from pid 150
   to pid 200 plus the actual launch UUID. It also checks the unchanged refusal and no keys.

5. **C-F5 — P1, fixed, small: an empty pane was reported as one line.**
   Input: empty or whitespace-only capture. Splitting the trimmed empty string produced `[""]`.
   `lastLines` now returns `[]`. The red-first “reports no lines” regression in
   [gjd-remote-look.test.ts](../../tests/gjd-remote-look.test.ts) now passes for both inputs.

6. **C-F6 — P2, remaining: containment is a snapshot, not an atomic filesystem boundary.**
   Input shape: another process replaces an ancestor/link after `insideCheck` and before a
   subsequent path-based operation. The writer and download's second ssh still resolve names
   again. No-overwrite publication is atomic at the selected destination, but that does not
   pin its ancestors. This is worth saying, particularly because uploads may be long; it is
   not a reason to build a descriptor-relative remote filesystem service for this single-user
   CLI. The reference doc now states the limit instead of promising unconditional containment.
   This is a residual risk, not a claim that the race was fixed. No race-hardening code or
   regression claiming to eliminate it was added. A stronger adversarial-concurrency contract
   would need a separate design covering directory creation, streaming, publication and cleanup.

7. **C-F7 — P2, evidence gap: the permission investigation's experiment is not reproducible from
   the candidate.** The investigation describes a mock API and a result matrix but includes no
   harness, raw permission responses, or exact invocation. Its table is author-reported
   evidence, not a result this review reran. The [upstream report](https://github.com/anthropics/claude-code/issues/98044)
   supports the related symlink/config-directory problem; it does not itself reproduce the
   stated sed matrix on 2.1.358. Retain the harness and result artefacts before relying on that
   matrix for a settings or storage-layout change. No settings or history layout were changed
   during this review, and no unprovided evidence was reconstructed.

The investigation's recommendation to use Read without changing settings is proportionate to
the evidence. Its bind-mount option is correctly labelled untested and must remain a proposal.
“Checked” means routed to a classifier, not necessarily approved: moving the shared directory
outside `.claude` therefore does not prove that every future prompt disappears. The underlying
two-path check and protected-write restriction agree with the official
[symlink documentation](https://code.claude.com/docs/en/permissions#symlinks) and
[protected-path documentation](https://code.claude.com/docs/en/permission-modes#protected-paths).

Other attacks and compatibility checks:

- **Hashing and inherited offset:** no defect found. Positional reads leave the offset unchanged.
  Added a platform-independent descriptor regression; Linux end-to-end transfer also passed for
  a 5 MiB + 7 byte binary file. A native macOS run was not available.
- **Ctrl-C during download:** an isolated fake ssh streamed partial bytes and blocked; SIGINT
  was sent to its fresh process group. The CLI exited 1 with `the copy stopped (SIGINT)`;
  no destination or `.part` remained. The empty handler allows synchronous cleanup here.
- **Success and replacement:** checksum mismatch and early-copy failure leave no published
  download; ordinary upload/download refuse existing names, including the writer's dangling-link
  and directory cases. `--force` remains explicit. The checksum proves staged bytes at the check,
  not permanence against subsequent edits by another process.
- **Existing `writeRemote` callers:** inspected every call. Prompts, launch/setup scripts and
  provision content remain strings encoded as UTF-8. Default clobber and executable handling
  remain unchanged; only upload needed its previous Buffer replaced with an open descriptor.
  No caller compatibility defect was found. Corrected its stale byte-count comment.
- **Read-only look:** `cmdLook` uses the non-mutating session listing and display/capture commands;
  it does not call title adoption, attach, resize or send-keys. IDs and line counts are validated,
  and captured controls are escaped. Private-tmux integration could not run in this sandbox.
- **Steering safety:** the additional scan only supplies a sentence after the candidate search
  has already failed. No successful verification or send path was widened.

Validation:

- Upload/download: **60 passed**, including real generated shell and fake-ssh round trip.
- Move: **23 passed, 12 skipped** (private-tmux usability gate).
- Fleet steering: **98 passed**.
- Look: **4 passed, 2 skipped** (tmux subprocess restriction).
- Tell: the `joinLines` test passed; the full existing suite timed out in its subprocess tests.
  The sandbox is the likelier cause: a minimal Node spawn returned `EPERM`, and pipe-fed `cat`
  stalled independently of the CLI. The upload fixtures now use file-backed stdio, and the look
  gate checks the subprocess error as well as status, so those suites can give useful evidence.
- `npm run typecheck` and `npm run test:which -- --run` hit the tsx IPC `listen EPERM` restriction.
  The equivalent `node --import tsx scripts/typecheck.ts` **passed all five TypeScript projects,
  import-loop checks and source coverage**. No full test-selection run is claimed.
- Scoped Biome lint passed with existing warnings; `git diff --check` passed.

The [postmortem](../postmortems/261228b-a-checked-identity-must-survive-the-write.md) records the
brief-copy failure class and the related fail-open check. Nothing was committed or pushed.

**Verdict: ship with fixes.**
