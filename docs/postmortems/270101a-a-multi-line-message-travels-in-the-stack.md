# A multi-line message travels in the stack

**What happened.** On 2026-12-08 a `LabelsFailed` reached Sentry (SPIDERYARN-READING2-QR) with its
message withheld, as designed, and the message's last line in full, as the filename of a stack frame:
*"were not integers. Nothing has been written."* That sentence is ours and harmless. An error whose
later lines quote an article would have gone the same way.

**Root cause.** `sanitise` (src/monitoring-scrub.ts) rewrote the *first line* of `err.stack`, on the
belief that the message is one line long. V8 starts the stack with the whole message. Sentry's Node
parser can take a loose "at …" in a later line for a frame, and `safeFrame` passed its filename.
The first-line rewrite dates to b8745a07e.

**The class: a redaction that knows the usual shape of a secret, not its extent.** The header lists
"the stack's first line" as a leak already closed, and its test used a one-line message, so test and
code shared the assumption.

**The fix.** Match the whole V8 header at the start of the stack and keep frame lines after it.
Firefox and Safari can start directly with a frame. For raw events, `safeEvent` checks the SDK's
frames against the original exception because the SDK can truncate the value and decode filenames.
It also removes source map entries for discarded frames. A multi-line message stays withheld even
if it ends in a recognised code.

The database wrapper had the same fault (`src/store/db-errors.ts` § `framesOf` kept everything from
the first line beginning "at"), and its errors quote the values of a failed query. Both now use
`frameLines`.

**Limit.** A string stack cannot distinguish a real frame from an identical line left by an old
message if the current message is exactly its prefix up to a newline.

**What would have caught it.** A sentinel on the second line of a message. That test exists now, for
all three paths. For the next field: put the sentinel in the awkward shape of the value, not the tidy one.

**What was not checked.** Every older event in Sentry. The four open issues were read, and QR is the
only one carrying such a line.
