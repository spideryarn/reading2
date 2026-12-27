#!/bin/bash
# ONE feedback sweep, every six hours from feedback-sweep.timer. A script looks first
# (scripts/overseer-feedback-gate.ts) and Claude starts only if it found something, told what
# (docs/plans/261227a). The prompt is prompt-feedback-sweep.md beside this script; the debrief goes
# to OVERSEER_SCRATCH. A run-claude job under the box's default login, not a gjd-remote session.
#
# Exits 0 when there was nothing to do; else run-claude's status, or 3 if that was 0 and no feedback
# list was read during the sweep: a model that stops at a failed command still ends well. 4 when the
# gate could not tell. Anything but 0 marks the unit failed and box-health tells the Overseer.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
S=${OVERSEER_SCRATCH:?set OVERSEER_SCRATCH to the Overseer working directory; see scripts/overseer-tools/README.md}
cd "$HOME/code/spideryarn2" || exit 1
PROMPT=$HERE/prompt-feedback-sweep.md
LOG=$HOME/code/spideryarn2/logs/feedback-sweep-loop.log
mkdir -p "$S" "$(dirname "$LOG")" || exit 1
unset CLAUDE_CONFIG_DIR
stamp=$(date -u +%H%M)
# overseer-feedback.ts writes the list's last line and "complete" here once it has read it. A
# directory of this run's own, whose name the debrief and the log take too: the stamp repeats
# daily and two sweeps can start in one minute.
receipts=$(mktemp -d "$S/fbsweep-$stamp-XXXXXX") || exit 1
run=$(basename "$receipts")
trap 'rm -rf "$receipts"' EXIT
export OVERSEER_FEEDBACK_RECEIPT=$receipts/listed
./node_modules/.bin/tsx scripts/overseer-feedback-gate.ts > "$receipts/found" 2>> "$LOG"
gate=$?
cat "$receipts/found" >> "$LOG"
if [ "$gate" -eq 10 ]; then
  echo "$(date -u +%FT%TZ) $run nothing to do; no Claude started" | tee -a "$LOG"
  exit 0
elif [ "$gate" -ne 0 ]; then
  echo "$(date -u +%FT%TZ) $run FAILED: the gate could not tell whether there is work (exit $gate); no Claude started" | tee -a "$LOG"
  exit 4
fi
{ cat "$PROMPT" && printf '\n## What the script that started you found\n\n' && cat "$receipts/found"; } > "$receipts/prompt.md" || exit 1
echo "$(date -u +%FT%TZ) starting $run (run-claude, ambient login)" | tee -a "$LOG"
./node_modules/.bin/tsx scripts/run-claude.ts --model opus --effort high --access write --tools Read,Grep,Glob,Bash,Edit,Write,TodoWrite \
  --timeout-minutes 150 --prompt-file "$receipts/prompt.md" \
  --output "$S/$run.md" --activity-log "$S/$run.activity.jsonl" >> "$LOG" 2>&1
rc=$?
receipt_problem() {
  if [ -f "$OVERSEER_FEEDBACK_RECEIPT" ] && grep -q '^unswept: [0-9]' "$OVERSEER_FEEDBACK_RECEIPT" &&
    [ "$(tail -n 1 "$OVERSEER_FEEDBACK_RECEIPT")" = complete ]; then return; fi
  if [ -e "$OVERSEER_FEEDBACK_RECEIPT" ]; then echo "what it left is not a feedback list's receipt, so writing that may have failed"
  elif grep -q "its receipt could not be written" "$S/$run.activity.jsonl" 2>/dev/null; then echo "the list was read, but its receipt could not be written"
  else echo "the sweep never read the feedback list"; fi
}
problem=$(receipt_problem)
if [ "$rc" -eq 0 ] && [ -n "$problem" ]; then
  echo "$(date -u +%FT%TZ) $run FAILED: run-claude ended well, but $problem" | tee -a "$LOG"
  rc=3
fi
echo "$(date -u +%FT%TZ) $run exit=$rc debrief=$S/$run.md" | tee -a "$LOG"
exit "$rc"
