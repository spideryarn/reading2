1. **C-F1–C-F5 all do what round one claims.** C-F1 replaces only the conversation suffix; C-F2 uses exclusive copying before termination or metadata changes; C-F3 fails closed when either path resolution fails; C-F4 prefers a readable interactive Claude for diagnostics without widening permission to send; C-F5 returns zero lines for blank captures. **No new P0 or P1 found.**

2. **The mock table matches the retained output; the conclusions need qualification.**
   - **C-F8 — P2:** [Investigation, line 68](/var/tmp/spideryarn-worktrees/gjd-remote-several-accounts/docs/investigations/261228d-extra-account-stops-at-its-own-saved-output.md:68) says moving history outside `.claude` “stops these prompts.” The output proves only that these commands reach an **unavailable safety check**, not that they run or avoid future prompts. Say that the tested layout removes the unconditional refusal.
   - **C-F9 — P2:** The live table cannot be verified against `-results.txt`: it contains mock runs only, and the harness contains neither `awk` nor the `/NEXT RUN/,$p` experiment. Those remain explicitly attributed observations, not reproduced evidence. Line 50 also generalizes beyond the individual commands tested.

3. **C-F10 — P3:** The [saved-output advice](/var/tmp/spideryarn-worktrees/gjd-remote-several-accounts/docs/project/hetzner-remote-server-box.md:1004) is directionally supported but too broad. Read worked in the tested auto-mode cases; particular `grep` and `awk` commands reportedly worked once. This does not establish blanket approval for those tools. Qualify it with “in auto mode” and “the tested read-only forms.”

No files changed. Tests were not rerun: the prescribed command first builds fleet assets, conflicting with “change no files.”

**ship with fixes**