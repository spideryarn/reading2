/**
 * Text a failed command printed, with anything credential-shaped taken out, before
 * it reaches the page or a log. A net under the real defence, which is that the
 * command was not given the credential (app-command.ts § `reportEnv`): some load
 * their own. tests/fleet-redact.test.ts holds this to the app's copy, in
 * `scripts/control-plane.ts`.
 */
const GONE = "[redacted]";

export function redactCredentials(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, GONE)
    .replace(/([a-z][a-z0-9+.-]{0,30}:\/\/)[^\s"'<>]*@/gi, `$1${GONE}@`)
    .replace(/([?&](?:password|passwd|pwd|token|access_token|api_?key)=)[^\s&"']+/gi, `$1${GONE}`)
    .replace(/\b(Bearer\s+)[\w.~+/=-]{8,}/gi, `$1${GONE}`)
    .replace(/\b(authorization:\s*Basic\s+)\S+/gi, `$1${GONE}`)
    // NAME=value, "name": "value" and { name: 'value' }; a bare `token: words` is a sentence.
    .replace(/\b([A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|TOKEN|KEY|CREDENTIALS?|_PWD|_DSN)(?:_[A-Z0-9_]+)?=)("[^"]*"|'[^']*'|[^\s"',;]+)/g, `$1${GONE}`)
    .replace(/\b(\w*(?:secret|password|passwd|token|api_?key|private_?key|credentials?)\w*["']?\s*[:=]\s*)("[^"]*"|'[^']*')/gi, `$1${GONE}`)
    .replace(/\b(?:sk|pk|rk|sb_secret|gh[opsu]|github_pat|xox[abprs]|whsec)[-_][\w-]{16,}/g, GONE)
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, GONE);
}
