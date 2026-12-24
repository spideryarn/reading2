/**
 * cloud-init.yaml read by a real YAML parser, and the preflight people run
 * before building a server, run for real. The line that broke is kept here
 * word for word, so both are seen to refuse it.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readCloudInit, renderCloudInit } from "../scripts/cloud-init-config.js";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const HETZNER = path.join(REPO, "infra/hetzner");
const TEMPLATE = readFileSync(path.join(HETZNER, "cloud-init.yaml"), "utf8");
const VARS = {
  username: "greg", volume_id: "1", timezone: "Europe/London", node_major: "26", swap_gb: "16",
  ssh_public_key: "ssh-ed25519 AAAA test@example",
  helper_b64: readFileSync(path.join(HETZNER, "github-owner-credential-helper.sh")).toString("base64"),
};
const read = (template: string) => readCloudInit(renderCloudInit(template, VARS), "greg");

/** The runcmd entry back on its `-` line, unquoted, as it was from 2026-09-01 to 2026-12-24. */
const BROKEN = TEMPLATE.replace("  - |\n    bash -o pipefail", "  - bash -o pipefail");

describe("cloud-init.yaml", () => {
  it("parses, with the user, files and commands we rely on", () => {
    const config = read(TEMPLATE);
    expect(config.problems).toEqual([]);
    expect(config.files.find((f) => f.path === "/etc/gjd-provision.env")?.content).toBe(
      "GJD_USERNAME=greg\nGJD_VOLUME_ID=1\nGJD_NODE_MAJOR=26\nGJD_SWAP_GB=16\n",
    );
  });

  it("writes the status file the doctor reads, when its command is run", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "cloud-init-"));
    try {
      const status = path.join(dir, "status");
      const [command = ""] = read(TEMPLATE).runcmd;
      const r = spawnSync("sh", ["-c", command.replaceAll("/var/log/gjd-provision-status", status).replace("date -Is", "echo NOW")], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      expect(readFileSync(status, "utf8")).toBe(
        "ran: NOW\nattempt: none\nPROVISION NOT RUN (cloud-init bootstrapped this box; run: gjd-remote provision)\n",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is refused with the line that broke it, and with a command that is a mapping", () => {
    expect(BROKEN).not.toBe(TEMPLATE);
    expect(read(BROKEN).problems.join()).toContain("not valid YAML");
    expect(read(TEMPLATE.replace("runcmd:\n", "runcmd:\n  - echo ran: now\n")).problems.join()).toContain("not a string or a list");
  });
});

describe("the preflight", () => {
  function preflight(template: string) {
    const dir = mkdtempSync(path.join(tmpdir(), "preflight-"));
    try {
      for (const f of ["provision.sh", "main.tf", "github-owner-credential-helper.sh"]) copyFileSync(path.join(HETZNER, f), path.join(dir, f));
      writeFileSync(path.join(dir, "cloud-init.yaml"), template);
      return spawnSync("npx", ["tsx", path.join(REPO, "scripts/check-cloud-init.ts"), path.join(dir, "cloud-init.yaml")], { cwd: REPO, encoding: "utf8" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("passes the file we ship and refuses the one that broke", () => {
    expect(preflight(TEMPLATE).status).toBe(0);
    const broken = preflight(BROKEN);
    expect(broken.status).toBe(1);
    expect(broken.stdout).toContain("not valid YAML");
  }, 60_000);
});
