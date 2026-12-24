# Would a new Hetzner box match the live one? Checked 2026-12-23

Up: [investigations.md](../project/investigations.md). The instructions checked are
[infra/hetzner/README.md](../../infra/hetzner/README.md) and
[provision.sh](../../infra/hetzner/provision.sh).

> whatever the provisioning setup instructions and scripts are, we want them to be idempotent, and
> we want to update them too, such that if we were to create a new server from scratch, it would
> sort of work more or less the same as this.
>
> — Greg, 2026-12-23

**In short: the configuration matches, and a day later a new server was built from it**
([Rehearsed on 2026-12-24](#rehearsed-on-2026-12-24)), once the faults below were fixed.
Everything the script writes is on the box with the same content, bar one unit's comment and the
default model. The script had last run to
the end on 2026-09-03; later changes were put on the box by hand, and the two had stayed in step.
On a **new** volume, several logins and personal settings are a person's job.

As it stood that morning the script could not have finished: one of its own checks failed on every
box, because it found `FLEET_ACT_ENABLED` in the unit's comment. A cross-family review found that and
seven more, now fixed ([below](#found-by-the-review)). `tests/provision-blocks.test.ts` runs the fixed
pieces against stubs, which is not the same as building a server.

The first attempt to build one then failed at the first step: `cloud-init.yaml` was not valid YAML, so
the new server ignored all of it. This audit missed that, because it compared files and never parsed
that one. Fixed, and written up in
[261224a](../postmortems/261224a-a-rebuild-path-nobody-had-run-since-it-changed.md).

**How.** Read-only over ssh: each file `provision.sh` writes was extracted, hashed and compared with
the box's, then package versions, enabled units, settings keys and the files under `/etc` that no
package owns. For this comparison `provision.sh` was **not** run and no server was built, so it says
nothing about the first-boot path ([Known holes](../project/hetzner-remote-server-box.md#known-holes)).

## Same on both

All 14 units but one, the `/tmp` ageing rule, `box-tidy.mjs`, the git credential helper, the status
line, the tmux block, the sshd, fail2ban, AppArmor and VNC files, both MCP registrations, the pinned
Supabase CLI and `playwright-core`, the test limits, git config and the editor.

## Different, and fixed in the repo

| What | Fix |
|---|---|
| The default Claude model was set by hand and by pinned id | `provision.sh` sets `opus`, the moving alias, and checks it |
| The apt timers were stopped at the start and restarted only near the end, so a run that died left them off; `unattended-upgrades` was never restarted at all | what was running comes back after the last apt step, or by an `EXIT` trap if a step dies first; `unattended-upgrades` always does |
| Chrome's package now keeps its own `.sources` file, so a re-run would have added a second source | ours goes once theirs is usable |
| `playwright@latest` chose the browser's system packages | pinned to the version used elsewhere in the script |
| README: dashboard "left disabled", feedback sweep "until he has", the loopback address "exported", MCP versions "current at provision time" | corrected, and the steps only a person can do are now one list |

## Found by the review

None of these shows up when a finished box is compared with the script. They appear only when it runs.

- The dashboard check above, on every run.
- On an empty volume, checking the dashboard's unit needs a program that comes with the checkout. The
  script now checks the rest, and prints what it could not verify.
- On a kept volume, `known_hosts` still has the old server's key for the loopback. The new server's
  own keys now go in `/etc/ssh/ssh_known_hosts`.
- A failed restart of the apt jobs was silent, and a job already running was not waited for.
- A first install could leave Chrome with two apt sources, ours and the package's. That is from reading
  the script; nobody saw it happen.
- A run that died while making swap was never put right by the next.
- The README's steps for a new volume needed a checkout before there was one.

## Rehearsed on 2026-12-24

On throwaway servers, Ubuntu 24.04, with `provision.sh` at sha256 `3ab92f6aa290…` except in the last
row:

| What | Result |
|---|---|
| The first server | ignored `cloud-init.yaml` entirely, the YAML fault; the rest are after that fix |
| Empty volume | `PROVISION OK`, 92 checks, about 3 minutes |
| A second run on it | OK in 52 seconds. A fingerprint before and after, 2,383 lines (files under `/etc` and `/usr/local`, user config, units, timers, swap, packages), was identical |
| A new server on the used volume | OK, 92 checks, files intact. With an old loopback key planted in the user's `known_hosts` the loopback works; without `/etc/ssh/ssh_known_hosts` it is refused |
| After a clone and `npm ci` | `systemd-analyze verify` passes on the real dashboard unit, and the dashboard answers 200 |
| Control-plane tests on that server | 8,050 passed. Two failed because of the tests themselves, fixed separately |
| The final version, `929aedac796f…`, on an empty volume | `PROVISION OK`, 93 checks, and no errors from cloud-init. A second run changed none of the 2,383 lines. Chrome has only `google-chrome.sources`; `/swapfile` is active and in fstab |

**Not rehearsed:** the logins, Tailscale, the Supabase stacks, and a re-run on the older live box. The
move of a used volume was rehearsed on the earlier version only; the final one differs in how it
handles Chrome's source, the system `known_hosts` and swap.

## Different, and left alone

- **Swap** is two 16 GB files on the box and one 32 GB file on a new one. Same total; the script
  never resizes swap.
- **`fleet-dashboard.service`** differs in a comment. The next run brings it into line.
- **A second Claude config directory** is still on the box and `provision.sh` still wires the status
  line into it, though that account was retired from the box on 2026-09-30. A new volume has neither.

## What a re-run would change

Versions, mostly: Claude Code, Codex, Docker, Node, Chrome and `gh` move to whatever is newest. A
Docker upgrade restarts both local Supabase stacks, and a Node upgrade can restart the box's own
services, so pick a quiet moment. It also reloads tmux's config, removes and re-adds the two browser
MCP servers, restarts sshd (open sessions survive), and sets the model to `opus`. It leaves the
Overseer's arming file and the feedback sweep's timer as they are.
