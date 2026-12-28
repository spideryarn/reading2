/**
 * The small, pure boundary between gjd-remote and the account registry command
 * that runs on the box. Account choice cannot happen in gjd-remote's calling
 * process: that process is often on Greg's Mac, while the registry, usage and
 * launch-reservation lock exist only on the box.
 */

const ACCOUNT_NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;
/** The checkout on the box whose `claude-accounts` every launch runs: the only place that says so.
 * Cutover changes this line, and jobs generated before it keep the old path, which must stay working. */
const BOX_ACCOUNTS_CHECKOUT = "/home/greg/code/spideryarn2";

export const shq = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

/** Shell text that runs one of the box's account scripts; `args` arrives already quoted. */
export const boxScriptCommand = (script: "claude-accounts" | "claude-session-move", args: string): string =>
  `cd ${shq(BOX_ACCOUNTS_CHECKOUT)} && ${shq("node_modules/.bin/tsx")} scripts/${script}.ts ${args}`;
const boxAccountsCommand = (args: string): string => boxScriptCommand("claude-accounts", args);

export function requestedClaudeAccount(requested: string | undefined): string {
  return requested ?? "auto";
}

export type ResolvedLaunchAccount = {
  name: string;
  family: "claude";
  stateDir: string | null;
  providerAccountId: string | null;
  providerTenantId: string | null;
  displayEmail: string | null;
  reason: string;
};

export type ParsedLaunchAccount =
  | { kind: "value"; account: ResolvedLaunchAccount }
  | { kind: "refused"; why: string };

/** Parse the one JSON record emitted by the box-side `resolve` subcommand. */
export function parseResolvedLaunchAccount(raw: string): ParsedLaunchAccount {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: "refused", why: "the account resolver did not return one JSON record" };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { kind: "refused", why: "the account resolver returned something other than an object" };
  }
  const o = value as Record<string, unknown>;
  const keys = Object.keys(o).sort();
  if (keys.join(",") !== "displayEmail,family,name,providerAccountId,providerTenantId,reason,stateDir") {
    return { kind: "refused", why: `the account resolver returned fields I do not understand (${keys.join(", ")})` };
  }
  if (typeof o.name !== "string" || !ACCOUNT_NAME.test(o.name)) {
    return { kind: "refused", why: "the account resolver returned an invalid account name" };
  }
  if (
    o.stateDir !== null &&
    (typeof o.stateDir !== "string" ||
      !o.stateDir.startsWith("/") ||
      o.stateDir.endsWith("/") ||
      o.stateDir.includes("\r") ||
      o.stateDir.includes("\n") ||
      o.stateDir.includes("\0"))
  ) {
    return { kind: "refused", why: "the account resolver returned an invalid config directory" };
  }
  if (
    o.displayEmail !== null &&
    (typeof o.displayEmail !== "string" ||
      o.displayEmail === "" ||
      o.displayEmail.includes("\r") ||
      o.displayEmail.includes("\n") ||
      o.displayEmail.includes("\0"))
  ) {
    return { kind: "refused", why: "the account resolver returned an invalid display email" };
  }
  if (o.family !== "claude") return { kind: "refused", why: "the account resolver returned the wrong family" };
  for (const key of ["providerAccountId", "providerTenantId"] as const) {
    if (o[key] !== null && (typeof o[key] !== "string" || o[key] === "" || /[\r\n\0]/.test(o[key]))) {
      return { kind: "refused", why: `the account resolver returned an invalid ${key}` };
    }
  }
  const ambient = o.stateDir === null;
  if (ambient !== (o.providerAccountId === null && o.providerTenantId === null)) {
    return { kind: "refused", why: "the account resolver returned a partial ambient identity" };
  }
  if (
    typeof o.reason !== "string" ||
    o.reason === "" ||
    o.reason.includes("\r") ||
    o.reason.includes("\n") ||
    o.reason.includes("\0")
  ) {
    return { kind: "refused", why: "the account resolver returned an invalid reason" };
  }
  return {
    kind: "value",
    account: {
      name: o.name,
      family: "claude",
      stateDir: o.stateDir,
      providerAccountId: typeof o.providerAccountId === "string" ? o.providerAccountId : null,
      providerTenantId: typeof o.providerTenantId === "string" ? o.providerTenantId : null,
      displayEmail: o.displayEmail,
      reason: o.reason,
    },
  };
}

/**
 * Run in ssh, not locally. The hidden CLI owns the on-box choose-and-reserve
 * lock; stdout is reserved for its one machine-readable result.
 */
export function accountResolveCommand(
  requested: string,
  launchName: string,
  sessionUuid = launchName,
  waitSeconds = 0,
): string {
  return boxAccountsCommand(
    `resolve --account ${shq(requested)} --launch-name ${shq(launchName)} --session-uuid ${shq(sessionUuid)} ` +
    `--wait-seconds ${shq(String(waitSeconds))}`,
  );
}

/**
 * Why the on-box resolver failed, in words a person can act on.
 *
 * `lastWords()` takes the final two lines of stderr, which for a Node crash are
 * a blank line and `Node.js v26.8.1` — so the first real failure here read
 * "the box refused account 'mindstone': Node.js v26.8.1" and said nothing at
 * all. The cause was two screens higher up.
 *
 * The common cause is worth naming outright: **accounts resolve from the
 * PRIMARY checkout**, deliberately, because the registry and the reservation
 * lock are box-global and must have one owner. So a launch from a worktree runs
 * the primary's copy of this code, and a change that has not landed on `dev`
 * and been pulled there is simply not present.
 */
export function accountResolveFailure(stderr: string, requested: string, boxCheckout = BOX_ACCOUNTS_CHECKOUT): string {
  const lines = stderr.trim().split("\n").map((line) => line.trim()).filter(Boolean);
  const cause = lines.find((line) => /Error:|ERR_[A-Z_]+|FATAL/.test(line)) ?? lines.at(-1) ?? "no output";
  const missingModule = stderr.includes("ERR_MODULE_NOT_FOUND") && stderr.includes("claude-accounts.ts");
  const hint = missingModule
    ? ` — ${boxCheckout} has no scripts/claude-accounts.ts, so this change is not on the box's primary checkout yet;`
      + " accounts resolve there, not from your worktree. Land it on dev and pull it there."
    : "";
  return `the box refused account '${requested}': ${cause}${hint}`;
}

export function accountOutcomeCommand(sessionUuid: string, outcome: "started" | "completed" | "failed"): string {
  return `(${boxAccountsCommand(`outcome --session-uuid ${shq(sessionUuid)} --value ${shq(outcome)}`)})`;
}

/**
 * Lines inserted into the generated job only for a flagged launch. `failure`
 * is gjd-remote's existing failTo() expression, so either guard leaves the
 * same durable FATAL note as its cd and command-v guards.
 *
 * Auth status contains identity metadata, not credentials. We never inspect,
 * print or pass either OAuth token here.
 */
export function accountJobLines(
  account: ResolvedLaunchAccount | undefined,
  failures: { missingConfig: string; wrongIdentity: string },
  verifyCommand?: string,
  cwd?: string,
): string {
  if (account === undefined) return "";
  if (account.stateDir === null) return "";
  return [
    `[ -d ${shq(account.stateDir)} ] || ${failures.missingConfig}`,
    `${verifyCommand ?? `(${boxAccountsCommand(`verify --account ${shq(account.name)}${cwd === undefined ? "" : ` --cwd ${shq(cwd)}`}`)} >/dev/null)`} || ${failures.wrongIdentity}`,
  ].join("\n");
}

/** Route only the paid Claude process; the login shell after it inherits none
 * of this state. The namespace removals are credential precedence, not cleanup. */
export function accountClaudeCommand(
  account: ResolvedLaunchAccount | undefined,
  command: string,
): string {
  if (account === undefined) return command;
  // The usual login is a choice too, so it gets the same clean start: an
  // inherited CLAUDE_CONFIG_DIR would quietly make it a different account.
  return (
    `( unset "\${!ANTHROPIC_@}" "\${!CLAUDE_@}" CLAUDECODE; ` +
    `${account.stateDir === null ? "" : `CLAUDE_CONFIG_DIR=${shq(account.stateDir)} `}${command} )`
  );
}

/** Tmux metadata is absent only when account resolution was not performed. */
export function accountTmuxFlag(account: ResolvedLaunchAccount | undefined): string {
  return account === undefined ? "" : `-e CLAUDE_ACCOUNT=${shq(account.name)}`;
}

/** Includes its own separator for direct concatenation into the tmux command. */
export function accountTmuxPrefix(account: ResolvedLaunchAccount | undefined): string {
  const flag = accountTmuxFlag(account);
  if (flag === "" || account === undefined) return "";
  return `${flag} -e CLAUDE_ACCOUNT_META=${shq(accountMetadata(account))} `;
}

/** The value of `CLAUDE_ACCOUNT_META` in a session's tmux environment. */
export function accountMetadata(account: Pick<ResolvedLaunchAccount, "family" | "name" | "providerAccountId">): string {
  return JSON.stringify({
    v: 2,
    family: account.family,
    name: account.name,
    providerAccountId: account.providerAccountId,
  });
}
