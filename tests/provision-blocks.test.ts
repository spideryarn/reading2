/**
 * Pieces of `infra/hetzner/provision.sh`, run for real against a throwaway
 * directory: the states a half-finished run, a rebuilt server or an empty volume
 * leaves behind. Nothing here needs root, Linux or a network; the commands that
 * would are stubs that record what they were asked.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const PROVISION = readFileSync(`${REPO}infra/hetzner/provision.sh`, "utf8");
const DASHBOARD_UNIT = readFileSync(`${REPO}infra/hetzner/systemd/fleet-dashboard.service`, "utf8").replaceAll("@USER@", "greg");

let root = "";
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "provision-blocks-"));
  for (const dir of ["bin", "etc/apt/sources.list.d", "etc/ssh", "etc/sysctl.d", "etc/systemd/system", "home"]) {
    mkdirSync(path.join(root, dir), { recursive: true });
  }
  writeFileSync(path.join(root, "calls"), "");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** From the line starting `from` up to the line starting `to`. Throws rather than running an empty block. */
function block(from: string, to: string): string {
  const start = PROVISION.indexOf(`\n${from}`);
  const end = PROVISION.indexOf(`\n${to}`, start + 1);
  if (start === -1 || end === -1) throw new Error(`provision.sh has no block from «${from}» to «${to}»`);
  return PROVISION.slice(start + 1, end + 1);
}

function stub(name: string, body: string) {
  writeFileSync(path.join(root, "bin", name), `#!/bin/bash\necho "${name} $*" >> "${root}/calls"\n${body}\n`, { mode: 0o755 });
}

/** Every absolute path a block writes is moved under `root`, so the real one is out of reach. */
function run(script: string) {
  const moved = script
    .replace(/(?<![\w.])\/(etc|home)\//g, `${root}/$1/`)
    .replace(/(?<![\w.])\/swapfile/g, `${root}/swapfile`);
  return spawnSync("bash", ["-euo", "pipefail", "-c", moved], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${root}/bin:${process.env.PATH ?? ""}`, GJD_SWAP_GB: "1", USER_NAME: "greg" },
  });
}

const at = (rel: string) => path.join(root, rel);
const read = (rel: string) => readFileSync(at(rel), "utf8");
const calls = () => read("calls");
const CHECKER = `REPORT=""; fail=0\n${block("say() {", "\n")}\n`;

describe("the apt jobs", () => {
  const stopBlock = block("apt_get() {", 'echo "=== swap ==="');
  const restoreBlock = block('run 300 "install python3-venv"', 'echo "=== git ==="');
  const RUN_STUB = "run() { :; }\n";

  /** `active` is what `is-active` says yes to; `broken` will not start. */
  function systemctl(active: string[], broken: string[] = []) {
    stub("sleep", "exit 0");
    stub(
      "systemctl",
      `case "$1" in
  is-active) for u in ${active.join(" ")} ""; do [ -n "$u" ] && [ "\${!#}" = "$u" ] && { echo active; exit 0; }; done; echo inactive; exit 3 ;;
  start) for u in ${broken.join(" ")} ""; do [ -n "$u" ] && case " $* " in *" $u "*) exit 1 ;; esac; done ;;
esac
exit 0`,
    );
  }
  const started = () => calls().split("\n").filter((l) => l.startsWith("systemctl start")).join(" ");

  it("come back when a step dies early, and the exit code is the step's", () => {
    systemctl(["apt-daily.timer", "apt-daily-upgrade.timer"], ["apt-daily.timer"]);
    const r = run(`${stopBlock}\nexit 7`);
    expect(r.status, r.stderr).toBe(7);
    expect(started()).toContain("apt-daily-upgrade.timer");
    expect(started()).toContain("unattended-upgrades");
    expect(r.stderr).toContain("could not start apt-daily.timer");
  });

  it("leave a timer off if it was off, but always start unattended-upgrades", () => {
    systemctl(["apt-daily.timer"]);
    const r = run(`${RUN_STUB}${stopBlock}\n${restoreBlock}`);
    expect(r.status, r.stderr).toBe(0);
    expect(started()).toContain("apt-daily.timer");
    expect(started()).not.toContain("apt-daily-upgrade.timer");
    expect(started()).toContain("unattended-upgrades");
  });

  it("that will not start again are a FAIL in the report", () => {
    systemctl(["apt-daily.timer"], ["apt-daily.timer"]);
    const verdict = block('if [ -z "$apt_not_restored" ]', "# The number, not the file");
    const r = run(`${RUN_STUB}${stopBlock}\n${restoreBlock}\n${CHECKER}${verdict}\nexit "$fail"`);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("FAIL apt jobs not started again: apt-daily.timer");
  });

  it("are waited for while one is running, and named when the wait runs out", () => {
    systemctl(["apt-daily.timer", "apt-daily-upgrade.service"]);
    const r = run(stopBlock);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("still running after 15 minutes: apt-daily-upgrade.service");
    expect(started()).toContain("apt-daily.timer");
  });
});

describe("swap", () => {
  const swap = block('echo "=== swap ==="', 'echo "=== volume ==="');

  /** `usable` is whether the kernel would take the /swapfile that is there. */
  function machine(opts: { active?: boolean; usable?: boolean }) {
    stub("swapon", `case "$1" in --show*) ${opts.active ? `echo "${root}/swapfile"; echo "${root}/swapfile2"` : ":"} ;; *) exit ${opts.usable === false ? 1 : 0} ;; esac`);
    stub("blkid", "exit 2");
    stub("fallocate", 'touch "${!#}"');
    stub("mkswap", "exit 0");
    stub("sysctl", "exit 0");
  }
  const fstabLines = () => read("etc/fstab").split("\n").filter((l) => l.includes("/swapfile "));

  it.each([
    ["nothing there yet", { file: "", active: false, makes: true, activates: true }],
    ["a run that died while making the file", { file: "swapfile.gjd-unfinished", active: false, makes: true, activates: true }],
    ["a run that died before swapon", { file: "swapfile", active: false, makes: false, activates: true }],
    ["a run that died before fstab", { file: "swapfile", active: true, makes: false, activates: false }],
  ])("is finished from: %s", (_name, s) => {
    machine(s);
    writeFileSync(at("etc/fstab"), "# fstab\n");
    if (s.file) writeFileSync(at(s.file), "x");
    const r = run(swap);
    expect(r.status, r.stderr).toBe(0);
    expect(calls().includes("mkswap")).toBe(s.makes);
    expect(calls().includes(`swapon ${root}/swapfile`)).toBe(s.activates);
    expect(fstabLines()).toHaveLength(1);
    expect(existsSync(at("swapfile"))).toBe(true);
    expect(existsSync(at("swapfile.gjd-unfinished"))).toBe(false);
    expect(read("etc/sysctl.d/99-swappiness.conf")).toBe("vm.swappiness=10\n");
  });

  it("leaves two active files and their fstab lines exactly as they are", () => {
    machine({ active: true });
    const fstab = `${root}/swapfile none swap sw 0 0\n${root}/swapfile2 none swap sw 0 0\n`;
    writeFileSync(at("etc/fstab"), fstab);
    writeFileSync(at("swapfile"), "in use");
    expect(run(swap).status).toBe(0);
    expect(read("etc/fstab")).toBe(fstab);
    expect(read("swapfile")).toBe("in use");
    expect(calls()).not.toMatch(/fallocate|mkswap/);
  });
});

describe("a /swapfile that will not activate", () => {
  it("is left alone, and stops the run", () => {
    stub("swapon", 'case "$1" in --show*) ;; *) exit 1 ;; esac');
    stub("blkid", "exit 2");
    for (const c of ["fallocate", "mkswap", "sysctl"]) stub(c, "exit 0");
    writeFileSync(at("etc/fstab"), "");
    writeFileSync(at("swapfile"), "not ours");
    const r = run(block('echo "=== swap ==="', 'echo "=== volume ==="'));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("Not touching it");
    expect(read("swapfile")).toBe("not ours");
  });
});

describe("the swap checks", () => {
  const checks = block('check "swap active"', 'if [ -z "$apt_not_restored" ]');
  function verify(active: string, fstab: string) {
    stub("swapon", `case "$1" in --show=NAME) echo "${root}/${active}" ;; *) printf 'NAME TYPE\n${root}/${active} file\n' ;; esac`);
    writeFileSync(at("etc/fstab"), fstab.replaceAll("/swapfile", `${root}/swapfile`));
    return run(`${CHECKER}${checks}\nexit "$fail"`).status;
  }
  const GOOD = "/swapfile none swap sw 0 0\n";

  it("pass for /swapfile, active and in fstab", () => expect(verify("swapfile", GOOD)).toBe(0));
  it.each([
    ["only /swapfile2 is active", "swapfile2", GOOD],
    ["the fstab line is cut short", "swapfile", "/swapfile none\n"],
    ["the fstab line says noauto", "swapfile", "/swapfile none swap sw,noauto 0 0\n"],
    ["fstab has only /swapfile2", "swapfile", "/swapfile2 none swap sw 0 0\n"],
  ])("fail when %s", (_name, active, fstab) => expect(verify(active, fstab)).toBe(1));
});

describe("chrome's apt source", () => {
  const chrome = block('echo "=== chrome ==="', 'echo "=== playwright ==="');
  const OURS = "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main\n";
  const THEIRS = "Types: deb\nURIs: https://dl.google.com/linux/chrome-stable/deb/\nSuites: stable\n";
  const LIST = "etc/apt/sources.list.d/google-chrome.list";
  const SOURCES = "etc/apt/sources.list.d/google-chrome.sources";
  const BOOTSTRAP = "etc/apt/sources.list.d/gjd-chrome-bootstrap.list";
  /** What installing the package does: writes its own file, unless one is there. */
  const RUN = `run() { case "$2" in "install chrome") [ -e /etc/apt/sources.list.d/google-chrome.sources ] || printf '%s' '${THEIRS}' > /etc/apt/sources.list.d/google-chrome.sources ;; esac; }\n`;

  function provision(files: { list?: string; sources?: string }) {
    if (files.list !== undefined) writeFileSync(at(LIST), files.list);
    if (files.sources !== undefined) writeFileSync(at(SOURCES), files.sources);
    stub("chmod", "exit 0");
    const r = run(RUN + chrome);
    expect(r.status, r.stderr).toBe(0);
  }

  it.each([
    ["a first install", {}],
    ["a re-run", { sources: THEIRS }],
    ["both files left by an older version", { sources: THEIRS, list: OURS.replace("https", "http") }],
  ])("is only the package's own after %s", (_name, files) => {
    provision(files);
    expect(existsSync(at(LIST))).toBe(false);
    expect(existsSync(at(BOOTSTRAP))).toBe(false);
    expect(read(SOURCES)).toBe(THEIRS);
  });

  it("is ours when the package's is disabled", () => {
    provision({ sources: `${THEIRS}Enabled: no\n` });
    expect(read(BOOTSTRAP)).toBe(OURS);
  });

  const OTHER = "deb https://example.com/apt stable main\n";
  it.each([
    ["absent", undefined],
    ["disabled", `${THEIRS}Enabled: no\n`],
  ])("leaves somebody else's line alone when the package's file is %s", (_name, sources) => {
    provision({ list: OTHER, ...(sources === undefined ? {} : { sources }) });
    expect(read(LIST)).toBe(OTHER);
  });

  it.each([
    ["one source", 0, {}],
    ["the same address declared twice", 1, { list: OURS.replace("linux/chrome/", "linux/chrome-stable/") }],
    ["none, because it is disabled", 1, { sources: `${THEIRS}Enabled: no\n` }],
  ])("is counted by declaration: %s", (_name, status, files) => {
    const all: { list?: string; sources?: string } = { sources: THEIRS, ...files };
    writeFileSync(at(SOURCES), all.sources ?? "");
    if (all.list) writeFileSync(at(LIST), all.list);
    // What apt itself says: one address, once, unless it is disabled.
    stub("apt-get", all.sources === THEIRS ? "echo https://dl.google.com/linux/chrome-stable/deb/" : "exit 0");
    const counter = PROVISION.includes("\nchrome_sources_in() {") ? block("chrome_sources_in() {", "# Older versions") : "";
    expect(run(`${counter}${CHECKER}${block('check "chrome has exactly one apt source"', 'check "chrome runs"')}\nexit "$fail"`).status).toBe(status);
  });

  it("keeps a line somebody else put in the file", () => {
    provision({ sources: THEIRS, list: `# mine\n${OURS}` });
    expect(read(LIST)).toBe("# mine\n");
  });
});

describe("the box's own host keys", () => {
  const hostKeys = block("ssh_known=", "# ...and the address");
  const hostKey = (type: string) => {
    const file = at(`etc/ssh/ssh_host_${type}_key`);
    spawnSync("ssh-keygen", ["-q", "-t", type, "-N", "", "-C", "root@box", "-f", file]);
    return readFileSync(`${file}.pub`, "utf8").split(" ").slice(0, 2).join(" ");
  };

  it("are trusted for the loopback, replacing the last ones and nothing else", () => {
    const [ecdsa, ed25519] = [hostKey("ecdsa"), hostKey("ed25519")];
    writeFileSync(at("etc/ssh/ssh_known_hosts"), "example.com ssh-ed25519 KEEP\n127.0.0.1,localhost ssh-ed25519 OLD gjd-remote-loopback\n");
    for (let i = 0; i < 2; i++) expect(run(hostKeys).status).toBe(0);
    expect(read("etc/ssh/ssh_known_hosts")).toBe(
      "example.com ssh-ed25519 KEEP\n" +
        `127.0.0.1,localhost ${ecdsa} gjd-remote-loopback\n` +
        `127.0.0.1,localhost ${ed25519} gjd-remote-loopback\n`,
    );
  });
});

describe("the host key rewrite, when a read fails", () => {
  const hostKeys = block("ssh_known=", "# ...and the address");
  const BEFORE = "example.com ssh-ed25519 KEEP\nexample.org ssh-ed25519 KEEP2\n";

  it.each([
    ["the records already there", () => stub("grep", "echo 'example.com ssh-ed25519 KEEP'; exit 2")],
    ["a host key", () => writeFileSync(at("etc/ssh/ssh_host_rsa_key.pub"), "not a key\n")],
  ])("stops and leaves the file as it was: %s", (_name, breakIt) => {
    spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", at("etc/ssh/ssh_host_ed25519_key")]);
    writeFileSync(at("etc/ssh/ssh_known_hosts"), BEFORE);
    breakIt();
    expect(run(hostKeys).status).not.toBe(0);
    expect(read("etc/ssh/ssh_known_hosts")).toBe(BEFORE);
  });
});

describe("the dashboard checks", () => {
  const UNIT = "etc/systemd/system/fleet-dashboard.service";
  const TSX = "home/greg/code/spideryarn2/node_modules/.bin/tsx";

  function actEnabledCheck(unit: string, env?: string) {
    writeFileSync(at(UNIT), unit);
    if (env !== undefined) writeFileSync(at("etc/fleet-dashboard.env"), env);
    const line = PROVISION.split("\n").find((l) => l.startsWith('check "fleet dashboard does not name FLEET_ACT_ENABLED"'));
    if (!line) throw new Error("the FLEET_ACT_ENABLED check has gone");
    return run(`${CHECKER}${line}\nexit "$fail"`).status;
  }

  it("accept the unit we ship, whose comment names FLEET_ACT_ENABLED", () => {
    expect(actEnabledCheck(DASHBOARD_UNIT)).toBe(0);
    expect(actEnabledCheck(DASHBOARD_UNIT, "# FLEET_ACT_ENABLED is absent\nFLEET_BIND=127.0.0.1\n")).toBe(0);
  });

  it("refuse FLEET_ACT_ENABLED set in either file, even to nothing", () => {
    expect(actEnabledCheck(`${DASHBOARD_UNIT}Environment=FLEET_ACT_ENABLED=\n`)).toBe(1);
    expect(actEnabledCheck(DASHBOARD_UNIT, "FLEET_ACT_ENABLED=0\n")).toBe(1);
  });

  /** Stands in for the two things `systemd-analyze verify` objects to here. */
  function parseCheck(unit: string, checkout: boolean) {
    stub("systemd-analyze", `f="\${!#}"; ! grep -q '^nonsense' "$f" || exit 1; p=$(sed -n 's/^ExecStart=\\([^ ]*\\).*/\\1/p' "$f"); [ -x "$p" ] || [ "$p" = /bin/true ]`);
    const bin = at(TSX);
    if (checkout) {
      mkdirSync(path.dirname(bin), { recursive: true });
      writeFileSync(bin, "");
      chmodSync(bin, 0o755);
    }
    writeFileSync(at(UNIT), unit.replaceAll("/home/greg/", `${root}/home/greg/`));
    const from = PROVISION.includes("\ndashboard_tsx=") ? "dashboard_tsx=" : 'check "fleet dashboard unit parses"';
    return run(`${CHECKER}${block(from, 'check "fleet dashboard enabled"')}\nexit "$fail"`);
  }

  it("pass before there is a checkout, and say what is not verified", () => {
    const r = parseCheck(DASHBOARD_UNIT, false);
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain("NOT VERIFIED");
  });

  it("still refuse a malformed unit before there is a checkout", () => {
    expect(parseCheck(`${DASHBOARD_UNIT}nonsense\n`, false).status).toBe(1);
  });

  it("verify the real unit, with nothing to add, once there is one", () => {
    const r = parseCheck(DASHBOARD_UNIT, true);
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).not.toContain("NOT VERIFIED");
    expect(calls()).toContain(`verify ${at(UNIT)}`);
  });
});
