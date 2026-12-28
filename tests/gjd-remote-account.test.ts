import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  accountClaudeCommand,
  accountJobLines,
  accountOutcomeCommand,
  accountResolveCommand,
  accountResolveFailure,
  accountTmuxFlag,
  accountTmuxPrefix,
  parseResolvedLaunchAccount,
  requestedClaudeAccount,
} from "../scripts/gjd-remote-account.js";
import { accountNeutralEnv } from "./helpers/account-neutral-env.js";

const resolved = {
  name: "pool-two",
  family: "claude",
  stateDir: "/tmp/claude-pool-two",
  providerAccountId: "uuid-pool-two",
  providerTenantId: "org-pool-two",
  displayEmail: "pool-two@example.com",
  reason: "lowest seven-day usage (3%)",
} as const;

describe("the on-box account resolution boundary", () => {
  it("defaults an unflagged launch to auto while preserving an explicit main", () => {
    expect(requestedClaudeAccount(undefined)).toBe("auto");
    expect(requestedClaudeAccount("main")).toBe("main");
  });
  it("invokes the box's registry command with the requested account and launch name", () => {
    expect(accountResolveCommand("auto", "agent-one")).toContain(
      "scripts/claude-accounts.ts resolve --account 'auto' --launch-name 'agent-one'",
    );
    expect(accountResolveCommand("auto", "agent-one", "session-one", 7200)).toContain("--wait-seconds '7200'");
  });

  it("accepts one complete machine-readable result", () => {
    expect(parseResolvedLaunchAccount(`${JSON.stringify(resolved)}\n`)).toEqual({ kind: "value", account: resolved });
  });

  it.each([
    ["extra output", `${JSON.stringify(resolved)}\nnoise`],
    ["relative state dir", JSON.stringify({ ...resolved, stateDir: "relative" })],
    ["trailing slash", JSON.stringify({ ...resolved, stateDir: "/tmp/pool/" })],
    ["unsafe account name", JSON.stringify({ ...resolved, name: "pool two" })],
    ["missing display email", JSON.stringify({ ...resolved, displayEmail: "" })],
  ])("refuses %s", (_label, raw) => {
    expect(parseResolvedLaunchAccount(raw).kind).toBe("refused");
  });
});

/** Written out in full, and passing before the path moved behind one name (slice 1b, plan 261223a):
 * launches already queued on the box hold this exact text. */
describe("the generated box commands, byte for byte", () => {
  const CD = "cd '/home/greg/code/spideryarn2' && 'node_modules/.bin/tsx' scripts/claude-accounts.ts";

  it("resolve, outcome and verify", () => {
    expect(accountResolveCommand("auto", "agent-one", "session-one", 7200)).toBe(
      `${CD} resolve --account 'auto' --launch-name 'agent-one' --session-uuid 'session-one' --wait-seconds '7200'`,
    );
    expect(accountResolveCommand("it's", "agent-one")).toBe(
      `${CD} resolve --account 'it'\\''s' --launch-name 'agent-one' --session-uuid 'agent-one' --wait-seconds '0'`,
    );
    expect(accountOutcomeCommand("session-one", "failed")).toBe(`(${CD} outcome --session-uuid 'session-one' --value 'failed')`);
    const failures = { missingConfig: "FAIL_CONFIG", wrongIdentity: "FAIL_IDENTITY" };
    expect(accountJobLines(resolved, failures)).toBe(
      `[ -d '/tmp/claude-pool-two' ] || FAIL_CONFIG\n(${CD} verify --account 'pool-two' >/dev/null) || FAIL_IDENTITY`,
    );
    expect(accountJobLines(resolved, failures, undefined, "/repo/worktree")).toBe(
      `[ -d '/tmp/claude-pool-two' ] || FAIL_CONFIG\n(${CD} verify --account 'pool-two' --cwd '/repo/worktree' >/dev/null) || FAIL_IDENTITY`,
    );
  });

  it("the hint when the box has no such command", () => {
    expect(accountResolveFailure("Error [ERR_MODULE_NOT_FOUND]: claude-accounts.ts", "auto")).toContain(
      " — /home/greg/code/spideryarn2 has no scripts/claude-accounts.ts",
    );
  });
});

describe("the account-specific Claude job preflight", () => {
  it("does not export the selected config dir", () => {
    const lines = accountJobLines(resolved, { missingConfig: "FAIL_CONFIG", wrongIdentity: "FAIL_IDENTITY" }, undefined, "/repo/worktree");
    expect(lines).not.toContain("export CLAUDE_CONFIG_DIR");
    expect(lines).toContain("/tmp/claude-pool-two");
    expect(lines).toContain("FAIL_CONFIG");
    expect(lines).toContain("FAIL_IDENTITY");
    expect(lines).toContain("--cwd '/repo/worktree'");
  });

  it("scopes routing to the Claude process and clears every competing credential", () => {
    const command = accountClaudeCommand(resolved, "claude --session-id abc");
    expect(command).toContain("CLAUDE_CONFIG_DIR='/tmp/claude-pool-two'");
    expect(command).toContain("claude --session-id abc");
  });

  it("does not leave the selected config dir in the shell after Claude exits", () => {
    const root = mkdtempSync(path.join(tmpdir(), "gjd-account-scope-"));
    try {
      const bin = path.join(root, "bin");
      mkdirSync(bin);
      writeFileSync(path.join(bin, "claude"), "#!/bin/sh\nprintf '%s|%s|%s|%s|%s|%s|%s|%s\\n' \"$CLAUDE_CONFIG_DIR\" \"\${ANTHROPIC_AUTH_TOKEN-unset}\" \"\${ANTHROPIC_API_KEY-unset}\" \"\${ANTHROPIC_BASE_URL-unset}\" \"\${ANTHROPIC_CUSTOM_HEADERS-unset}\" \"\${CLAUDE_CODE_OAUTH_TOKEN-unset}\" \"\${CLAUDE_CODE_USE_BEDROCK-unset}\" \"\${CLAUDE_FUTURE_PROVIDER-unset}\"\n");
      chmodSync(path.join(bin, "claude"), 0o755);
      const run = spawnSync("bash", ["-c", `${accountClaudeCommand(resolved, "claude")}\nprintf 'after=%s\\n' \"\${CLAUDE_CONFIG_DIR-unset}\"`], {
        encoding: "utf8",
        // The shell's starting state is the precondition of "after=unset", so the test fixes it
        // rather than inheriting whatever account the runner is on.
        env: accountNeutralEnv({
          PATH: `${bin}:${process.env.PATH ?? ""}`,
          ANTHROPIC_AUTH_TOKEN: "secret-a",
          ANTHROPIC_API_KEY: "secret-b",
          ANTHROPIC_BASE_URL: "https://wrong.invalid",
          ANTHROPIC_CUSTOM_HEADERS: "Authorization: Bearer wrong-account",
          CLAUDE_CODE_OAUTH_TOKEN: "secret-c",
          CLAUDE_CODE_USE_BEDROCK: "1",
          CLAUDE_FUTURE_PROVIDER: "some-new-precedence-rung",
        }),
      });
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("/tmp/claude-pool-two|unset|unset|unset|unset|unset|unset|unset");
      expect(run.stdout).toContain("after=unset");
      expect(run.stdout).not.toContain("secret-");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("never puts a credential into the generated lines", () => {
    const lines = accountJobLines(resolved, { missingConfig: "FAIL_CONFIG", wrongIdentity: "FAIL_IDENTITY" });
    expect(lines).not.toContain("accessToken");
    expect(lines).not.toContain("refreshToken");
    expect(lines).not.toContain("credential-that-must-never-escape");
  });

  it("adds tmux metadata for a selected account", () => {
    expect(accountTmuxFlag(resolved)).toBe("-e CLAUDE_ACCOUNT='pool-two'");
    expect(accountTmuxPrefix(resolved)).toContain("-e CLAUDE_ACCOUNT='pool-two'");
    expect(accountTmuxPrefix(resolved)).toContain('"name":"pool-two"');
    expect(accountTmuxPrefix(resolved)).not.toContain('"name":"auto"');
  });

  it("records the resolved ambient name, never auto, when no registry exists", () => {
    const ambient = {
      ...resolved,
      name: "ambient",
      stateDir: null,
      providerAccountId: null,
      providerTenantId: null,
      displayEmail: null,
      reason: "no account registry is configured; using the ambient Claude account",
    } as const;
    expect(accountTmuxPrefix(ambient)).toContain('"name":"ambient"');
    expect(accountTmuxPrefix(ambient)).not.toContain("auto");
  });

  it("runs bookkeeping and identity checks in subshells so they cannot change the job cwd", () => {
    expect(accountOutcomeCommand("session-one", "started")).toMatch(/^\(cd .*\)$/);
    expect(accountJobLines(resolved, { missingConfig: "FAIL_CONFIG", wrongIdentity: "FAIL_IDENTITY" }))
      .toMatch(/\n\(cd .*verify .*\) \|\| FAIL_IDENTITY$/);
  });

  it("starts the usual login from a clean environment too, with no config directory", () => {
    const ambient = { name: "ambient", family: "claude" as const, stateDir: null, providerAccountId: null, providerTenantId: null, displayEmail: null, reason: "asked" };
    const line = accountClaudeCommand(ambient, "claude --session-id x");
    expect(line).toContain("${!CLAUDE_@}");
    expect(line).not.toContain("CLAUDE_CONFIG_DIR=");
    expect(line).toMatch(/claude --session-id x \)$/);
  });

  it("leaves an unflagged launch completely ambient", () => {
    expect(accountJobLines(undefined, { missingConfig: "FAIL_CONFIG", wrongIdentity: "FAIL_IDENTITY" })).toBe("");
    expect(accountTmuxFlag(undefined)).toBe("");
    expect(accountTmuxPrefix(undefined)).toBe("");
  });

  it.each([
    ["missing config directory", false, false, 23],
    ["wrong provider identity", true, false, 24],
    ["the expected identity", true, true, 0],
  ] as const)("runs the guards without starting Claude: %s", (_label, makeConfig, identityMatches, expectedStatus) => {
    const root = mkdtempSync(path.join(tmpdir(), "gjd-account-job-"));
    try {
      const bin = path.join(root, "bin");
      const configDir = path.join(root, "config");
      mkdirSync(bin);
      if (makeConfig) mkdirSync(configDir);
      const lines = accountJobLines(
        { ...resolved, stateDir: configDir },
        { missingConfig: "exit 23", wrongIdentity: "exit 24" },
        identityMatches ? "true" : "false",
      );
      const run = spawnSync("bash", ["-c", `${lines}\nprintf 'STARTED\\n'`], {
        encoding: "utf8",
        env: accountNeutralEnv({ PATH: `${bin}:${process.env.PATH ?? ""}` }),
      });
      expect(run.status).toBe(expectedStatus);
      expect(run.stdout.includes("STARTED")).toBe(expectedStatus === 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
