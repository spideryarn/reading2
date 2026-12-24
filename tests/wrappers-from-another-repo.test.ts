/**
 * **The agent wrappers, when the checkout holding their code is not the one the work is in** —
 * slice 1b of plan 261223a.
 *
 * Two real temporary git repos: a TOOL holding a copy of the wrappers, and an APP that calls them by
 * absolute path from its own directory. The app also holds decoys of the wrappers' modules and its
 * own `.env.local`, so picking up the wrong copy shows. `claude`, `codex` and `tmux` are stand-ins
 * and HOME is a temporary directory: no model, no real login and no real account is ever touched.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { APP_DIR_VAR } from "../tools/fleet/app-target.js";
import { wrapperEnv } from "./helpers/wrapper-env.js";

const HERE = path.resolve(import.meta.dirname, "..");
const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "wrappers-elsewhere-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();
}

function write(file: string, text: string, mode?: number): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  if (mode !== undefined) chmodSync(file, mode);
}

function repo(name: string, origin: string): string {
  const dir = path.join(scratch, name);
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "dev");
  git(dir, "remote", "add", "origin", origin);
  git(dir, "commit", "-q", "--allow-empty", "-m", name);
  return dir;
}

/** The tool's own repo: the wrappers and what they import, with this checkout's dependencies. */
function toolRepo(name: string, envLoader: boolean): string {
  const dir = repo(name, "git@github.com:gregdetre/coordinator.git");
  const notDeps = (from: string) => !from.includes("node_modules");
  for (const sub of ["scripts", "tools"]) cpSync(path.join(HERE, sub), path.join(dir, sub), { recursive: true, filter: notDeps });
  mkdirSync(path.join(dir, "src"));
  for (const file of ["is-main.ts", ...(envLoader ? ["env.ts"] : [])]) cpSync(path.join(HERE, "src", file), path.join(dir, "src", file));
  symlinkSync(path.join(HERE, "node_modules"), path.join(dir, "node_modules"));
  write(path.join(dir, "package.json"), '{"type":"module"}\n');
  write(path.join(dir, ".env.local"), "FROM_TOOL_ENV=yes\nTOOL_SECRET_KEY=tool-value-never-shown\n");
  write(path.join(dir, ".codex", "config.toml"), "[permissions.review]\n");
  return dir;
}

const TOOL = toolRepo("the-tool", true);
const TOOL_WITHOUT_LOADER = toolRepo("the-tool-without-loader", false);

const APP = repo("the-app", "https://github.com/spideryarn/reading2.git");
const decoy = 'throw new Error("DECOY: the app\'s copy was loaded");\n';
for (const file of ["src/env.ts", "src/is-main.ts", "scripts/subagent-cli.ts", "scripts/launch-dir.ts"]) write(path.join(APP, file), decoy);
write(path.join(APP, "node_modules", ".bin", "tsx"), "#!/bin/sh\necho DECOY >&2\nexit 88\n", 0o755);
write(path.join(APP, ".env.local"), "FROM_APP_ENV=yes\nAPP_SECRET_KEY=app-value-never-shown\n");
write(path.join(APP, "prompts", "p.md"), "THE-APP-PROMPT");

const BIN = path.join(scratch, "bin");
const HOME = path.join(scratch, "home");
mkdirSync(HOME);
/* Each stand-in writes down where it was started; names of variables only, never a value. */
const RECORD = `{ printf 'cwd=%s\\n' "$PWD"; printf 'git=%s\\n' "$(git rev-parse --show-toplevel)"; for a in "$@"; do printf 'arg=%s\\n' "$a"; done; env | cut -d= -f1 | sed 's/^/env=/'; }`;
write(path.join(BIN, "claude"), `#!/bin/bash
if [ "$1" = auth ]; then echo '{"loggedIn":true,"authMethod":"claude.ai"}'; exit 0; fi
${RECORD} > ${scratch}/claude.saw
echo '{"type":"result","subtype":"success","is_error":false,"result":"CLAUDE-ANSWER"}'
`, 0o755);
write(path.join(BIN, "codex"), `#!/bin/bash
if [ "$1" = doctor ]; then
  printf '{"checks":{"config.load":{"status":"ok","details":["CODEX_HOME: %s","sqlite home: %s","model provider: openai"]},"auth.credentials":{"status":"ok","details":["auth file: %s/auth.json","auth storage mode: File"]}}}' "$CODEX_HOME" "$CODEX_HOME" "$CODEX_HOME"
  exit 0
fi
out=""; prev=""; for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done
{ ${RECORD}; printf 'stdin=%s\\n' "$(cat)"; } > ${scratch}/codex.saw
echo CODEX-ANSWER > "$out"
`, 0o755);
write(path.join(BIN, "tmux"), `#!/bin/bash\n${RECORD} > ${scratch}/tmux.saw\n`, 0o755);

const saw = (cli: string): string[] => readFileSync(path.join(scratch, `${cli}.saw`), "utf8").split("\n");

/** `<tool>/node_modules/.bin/tsx <tool>/scripts/<script>` with the app as the working directory. */
function fromApp(tool: string, script: string, args: string[], extra: NodeJS.ProcessEnv = {}, cwd = APP) {
  for (const cli of ["claude", "codex", "tmux"]) rmSync(path.join(scratch, `${cli}.saw`), { force: true });
  const env = wrapperEnv({ PATH: `${BIN}:${process.env.PATH ?? ""}`, HOME, ...extra });
  if (!(APP_DIR_VAR in extra)) delete env[APP_DIR_VAR];
  const r = spawnSync(path.join(tool, "node_modules", ".bin", "tsx"), [path.join(tool, "scripts", script), ...args], { cwd, encoding: "utf8", env });
  expect(`${r.stdout}${r.stderr}`).not.toContain("never-shown");
  return r;
}

const CODEX = ["--model", "gpt-stand-in", "--auth", "subscription-only", "--prompt-file", "prompts/p.md", "--output", "out/codex.md"];

describe("a wrapper run by absolute path from another repo", () => {
  it("run-claude works in the caller's repo, on the caller's paths, with its own modules", () => {
    const r = fromApp(TOOL, "run-claude.ts", ["--prompt-file", "prompts/p.md", "--output", "out/claude.md"]);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(path.join(APP, "out", "claude.md"), "utf8")).toContain("CLAUDE-ANSWER");
    expect(existsSync(path.join(APP, "out", "claude.md.activity.log"))).toBe(true);
    expect(saw("claude")).toEqual(expect.arrayContaining([`cwd=${APP}`, `git=${APP}`, "arg=THE-APP-PROMPT"]));
  }, 60_000);

  it("run-codex works in the caller's repo, on the caller's paths, with its own modules", () => {
    const r = fromApp(TOOL, "run-codex.ts", [...CODEX, "--sandbox", "read-only"]);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(path.join(APP, "out", "codex.md"), "utf8")).toContain("CODEX-ANSWER");
    const lines = saw("codex");
    expect(lines).toEqual(expect.arrayContaining([`cwd=${APP}`, `git=${APP}`, "stdin=THE-APP-PROMPT"]));
    expect(lines[lines.indexOf("arg=--cd") + 1]).toBe(`arg=${APP}`);
  }, 60_000);

  it("run-codex looks for the review profile in the caller's repo, not its own", () => {
    const config = path.join(APP, ".codex", "config.toml");
    // The tool's repo has the profile and the caller's does not: refused, naming the caller's file.
    const refused = fromApp(TOOL, "run-codex.ts", [...CODEX, "--sandbox", "review"]);
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain(config);
    write(config, "[permissions.review]\n");
    const ran = fromApp(TOOL, "run-codex.ts", [...CODEX, "--sandbox", "review"]);
    expect(ran.status, ran.stderr).toBe(0);
    expect(saw("codex")).toContain("arg=default_permissions=review");
  }, 60_000);

  it.each(["run-claude.ts", "run-codex.ts"])("%s --launch-dir loads its own launch-dir module", (script) => {
    const missing = path.join(scratch, "no-such-attempt");
    const r = fromApp(TOOL, script, ["--prompt", "p", "--launch-dir", missing]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(`${missing} does not exist`);
  }, 60_000);

  it("tmux-job runs, logs and labels the job in the caller's repo", () => {
    const r = fromApp(TOOL, "tmux-job.ts", ["echo", "hi"]);
    expect(r.status, r.stderr).toBe(0);
    const lines = saw("tmux");
    expect(lines[lines.indexOf("arg=-c") + 1]).toBe(`arg=${APP}`);
    expect(lines).toContain("arg=GJD_REPO=spideryarn/reading2");
    expect(r.stdout).toContain(path.join(APP, "logs", "tmux-jobs"));
  }, 60_000);
});

describe("which .env.local a wrapper reads", () => {
  it("is the tool's, never the caller's, and no secret crosses from either", () => {
    const r = fromApp(TOOL, "run-claude.ts", ["--prompt", "p", "--output", "out/env.md"]);
    expect(r.status, r.stderr).toBe(0);
    const lines = saw("claude");
    expect(lines).toContain("env=FROM_TOOL_ENV");
    for (const name of ["FROM_APP_ENV", "TOOL_SECRET_KEY", "APP_SECRET_KEY"]) expect(lines).not.toContain(`env=${name}`);
    expect(r.stderr).not.toContain("no src/env.ts");
  }, 60_000);

  it.each([
    ["run-claude.ts", ["--prompt", "p", "--output", "out/no-loader.md"]],
    ["run-codex.ts", [...CODEX, "--sandbox", "read-only"]],
  ])("%s says so when its checkout has no loader, and still runs", (script, args) => {
    const r = fromApp(TOOL_WITHOUT_LOADER, script, args);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr.match(/WARNING: .*no src\/env\.ts/g)).toHaveLength(1);
    expect(r.stderr).toContain(path.join(TOOL_WITHOUT_LOADER, ".env.local"));
  }, 60_000);

  it("names the tool's file when --auth env finds no credential", () => {
    const r = fromApp(TOOL, "run-claude.ts", ["--prompt", "p", "--auth", "env"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(path.join(TOOL, ".env.local"));
  }, 60_000);
});

describe("which repo a Codex pool account trusts", () => {
  const add = (name: string, extra: NodeJS.ProcessEnv) => {
    const r = fromApp(TOOL, "claude-accounts.ts", ["add", "--family", "codex", "--name", name, "--yes"], extra, TOOL);
    return { r, config: path.join(HOME, `.codex-${name}`, "config.toml") };
  };

  it("is the app's primary checkout, even when the app is named by one of its worktrees", () => {
    const tree = path.join(scratch, "app-worktree");
    git(APP, "worktree", "add", "-q", "--detach", tree);
    const { r, config } = add("one", { [APP_DIR_VAR]: tree });
    // Exit 1 is the ordinary "prepared, now log in" ending.
    expect(r.stdout, r.stderr).toContain("codex login");
    const text = readFileSync(config, "utf8");
    expect(text).toContain(`[projects."${APP}"]`);
    expect(text.match(/\[projects\./g)).toHaveLength(1);
  }, 60_000);

  it("is nothing at all when the app is not known: the seed is refused and says what to set", () => {
    const { r, config } = add("two", {});
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(APP_DIR_VAR);
    expect(existsSync(config)).toBe(false);
  }, 60_000);

  it("is not asked by the commands every launch runs", () => {
    const r = fromApp(TOOL, "claude-accounts.ts", ["resolve", "--account", "auto", "--launch-name", "x"], {}, TOOL);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ family: "claude", stateDir: null });
  }, 60_000);
});
