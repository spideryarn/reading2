# A rebuild path nobody had run since it changed

Up: [postmortems.md](../project/postmortems.md).

For almost four months, a new Hetzner server built from this repo would have ignored its whole
set-up file, and nothing here said so. The first rehearsal on a throwaway server found it, in
December 2026. The live box was built before the mistake and was never affected, no reader was, and
the cost was one failed test build. The day Greg really needed a new server, it would have been the
first thing to go wrong.

## What happened

[cloud-init.yaml](../../infra/hetzner/cloud-init.yaml) is what a new server reads on its first boot.
It makes the user, tightens ssh, and writes the settings `provision.sh` needs. The test server came
up with none of that:

```
Failed loading yaml blob. Invalid format at line 156 column 39 ... found character '%' that cannot start any token
empty cloud config
```

Line 156 was a shell command written straight after the list's dash:

```yaml
  - bash -o pipefail -c 'printf "ran: %s\nattempt: none\n..." ...'
```

The quotes are the shell's, not YAML's. To YAML this is unquoted text, and a colon followed by a
space inside unquoted text starts a mapping. One bad line makes the file unreadable, and cloud-init
carries on with an empty configuration.

It arrived in `81374f1a2` on 2026-09-01. That commit was itself a repair to the rebuild path: the file
had grown past Hetzner's size limit, so provisioning moved out of it, and this line was added to
say so on the server. Its message ends: *"NOT verified: a server built from the new cloud-init.yaml,
which needs creating one."*

### The second instance, one stage later

`provision.sh` ends by checking its own work, and one check failed on every box. It required that the
dashboard's systemd unit never mention `FLEET_ACT_ENABLED`; the unit has a comment explaining why it
is absent, and the check matched the comment. Both came in one commit, `62dca4913`, on 2026-09-08.
The last full run on the live box had been on 2026-09-03, so the check had never once run. A
cross-family review found it by reading, on 2026-12-23.

## The class: a path that changed after its last run

Each piece was edited, reviewed and checked, but the path was never walked again end to end. The live
box hid that, because it kept working, kept up to date by hand. A box that works says nothing about
the instructions for making another one.

## Why nothing went red

- **The preflight passed the file.** [check-cloud-init.ts](../../scripts/check-cloud-init.ts) had
  *"NO dependencies — not even a YAML parser"*, and was proud of it (`c6c98e565`). It found commands
  with a pattern: a line starting with a dash and `bash`. That is the author's own belief, that
  whatever follows the dash is the command, so the check and the line agreed and were both wrong. It
  printed `1 runcmd entries checked`.
- **The unit test and the server's check wanted opposite things.** `tests/systemd-units.test.ts`
  *requires* the comment in the unit, and the check on the server refused it. Nothing ran the two
  against the same file.
- **`tofu plan` cannot see it.** It stores a hash of the file, not what it means.
- **The audit compared the wrong things.** On 2026-12-23 an agent compared the live box with the repo
  and first wrote that a new server would match, "yes, more or less". The files did match. Nothing
  had been built from them. The review that sent the audit back missed the YAML too: it cited the
  preflight's pass.
- **The gap was known, and written down.** It was in the commit message above and under
  [Known holes](../project/hetzner-remote-server-box.md#known-holes). Neither can fail
  ([written-down-is-not-checked.md](../reusable/written-down-is-not-checked.md)).

## What would have caught it, ranked by ease against value

1. **Read the file with the kind of parser that will really read it.** Done: the preflight and
   `tests/cloud-init-config.test.ts` use a YAML parser and check the user, the files and that every
   command is text. Both go red on the original line.
2. **Run a script's checks against the files the script writes.** Done for the dashboard check, in
   `tests/provision-blocks.test.ts`, which runs it on the unit we ship. Most of the other checks
   still run only on a server.
3. **Build a throwaway server after changing either file, before relying on it.** The only one that
   covers the whole class, and it costs cents and a quarter of an hour or so. It is now in
   [the README](../../infra/hetzner/README.md#before-every-apply). It is a habit, so it can be
   forgotten.
4. **Have the preflight say when either file has changed since it last built a server**, from a hash
   recorded by the rehearsal. It would turn 3 into something visible. Not built: it is a new record to
   keep, so it is Greg's to decide.
5. **Run cloud-init's own `schema` command in the tests.** Rejected. It is the best judge, but it is
   not published as a package, so every test run would need its source. It is worth running by hand;
   it calls the old file invalid and the new one valid.

## The fix that is right for the long term

The shipped fix puts the command in a block, where YAML takes the text as it is, and gives the
preflight a real parser. Both are right to keep. But they close one way for the path to be broken.
The lasting fix is 3, with 4 if the habit does not hold.

On 2026-12-24, with both faults fixed, throwaway servers reached `PROVISION OK` on an empty volume, on a
second run, and on a used volume
([what was run, and what was not](../investigations/261223b-hetzner-box-versus-provisioning-audit.md#rehearsed-on-2026-12-24)).
`provision.sh` changed again the same day, and the final version was rehearsed too, on an empty volume.

## The thing I would tell myself

I had the hole in front of me. My audit said in its own method section that no server had been built,
and its first line still said yes. I checked everything I could compare, and let the size of that
stand in for the one thing I had not done. "The files match" and "it can be built from the files" are
different claims, and only a build is evidence for the second.
