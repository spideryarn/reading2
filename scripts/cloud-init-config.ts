/**
 * infra/hetzner/cloud-init.yaml, rendered as Terraform's templatefile() does and
 * then read as cloud-init does: with a real YAML parser. Shared by the preflight
 * (check-cloud-init.ts) and tests/cloud-init-config.test.ts.
 *
 * cloud-init answers a file it cannot parse by ignoring ALL of it: no user, no
 * ssh hardening, and only a warning in its log.
 * docs/postmortems/261224a-a-rebuild-path-nobody-had-run-since-it-changed.md
 */
import { parseDocument } from "yaml";

/** What the rest of the setup finds on a new server only because this file put it there. */
export const REQUIRED_FILES = [
  "/etc/ssh/sshd_config.d/00-hardening.conf",
  "/etc/gjd-provision.env",
  "/usr/local/bin/github-owner-credential-helper.sh",
];

export type CloudInit = {
  files: { path: string; content: string }[];
  /** Each entry as the shell gets it; a list entry is run without a shell, so it is only joined for reading. */
  runcmd: string[];
  problems: string[];
};

export function renderCloudInit(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll("${" + k + "}", v);
  return out.replaceAll("$${", "${"); // the escape Terraform consumes
}

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function readCloudInit(rendered: string, username: string): CloudInit {
  const out: CloudInit = { files: [], runcmd: [], problems: [] };
  // 1.1 because cloud-init reads it with PyYAML, which is a 1.1 parser.
  const doc = parseDocument(rendered, { version: "1.1" });
  for (const e of [...doc.errors, ...doc.warnings]) out.problems.push(`not valid YAML: ${e.message.split("\n")[0]}`);
  if (doc.errors.length > 0) return out;

  if (!rendered.startsWith("#cloud-config\n")) out.problems.push("the first line is not #cloud-config, so cloud-init would not read it as config");
  const config: unknown = doc.toJS();
  if (!isMap(config)) {
    out.problems.push("the file is not a YAML mapping");
    return out;
  }

  const user = list(config.users).find((u) => isMap(u) && u.name === username);
  if (!isMap(user)) out.problems.push(`users has no ${username}`);
  else if (!list(user.ssh_authorized_keys).some((k) => typeof k === "string" && k.startsWith("ssh-"))) out.problems.push(`${username} has no ssh key`);

  for (const f of list(config.write_files)) {
    if (!isMap(f) || typeof f.path !== "string" || typeof f.content !== "string") {
      out.problems.push(`a write_files entry is not a path with text content: ${JSON.stringify(f).slice(0, 80)}`);
      continue;
    }
    out.files.push({ path: f.path, content: f.encoding === "b64" ? Buffer.from(f.content, "base64").toString("utf8") : f.content });
  }
  for (const p of REQUIRED_FILES) if (!out.files.some((f) => f.path === p)) out.problems.push(`write_files has no ${p}`);

  for (const c of list(config.runcmd)) {
    if (typeof c === "string") out.runcmd.push(c);
    else if (Array.isArray(c) && c.every((x) => typeof x === "string")) out.runcmd.push(c.join(" "));
    else out.problems.push(`a runcmd entry is not a string or a list of strings: ${JSON.stringify(c).slice(0, 80)}`);
  }
  if (out.runcmd.length === 0) out.problems.push("runcmd has no commands");
  return out;
}
