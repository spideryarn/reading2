/**
 * What a failed command's stderr may carry onto the dashboard or into a log.
 * Every credential here is made up.
 */
import { expect, it } from "vitest";

import { redactCredentials as app } from "../scripts/control-plane.js";
import { redactCredentials as controlPlane } from "../tools/fleet/redact.js";

const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl";

it.each([
  ["a database URL", "connect postgres://reader:HIDE@db.example:5432/app failed", "connect postgres://[redacted]@db.example:5432/app failed"],
  ["a password with URL characters in it", "redis://:HI/D#E?@cache.example down", "redis://[redacted]@cache.example down"],
  ["a token as the user", "clone https://HIDE@git.example/r", "clone https://[redacted]@git.example/r"],
  ["a password in a query", "postgres://db/app?sslmode=x&password=HIDE&a=1", "postgres://db/app?sslmode=x&password=[redacted]&a=1"],
  ["an assignment", "STRIPE_SECRET_KEY=HIDE and PGPASSWORD='HIDE it' end", "STRIPE_SECRET_KEY=[redacted] and PGPASSWORD=[redacted] end"],
  ["JSON", '{"apiKey": "HIDE", "password":"HIDE", "port": 5}', '{"apiKey": [redacted], "password":[redacted], "port": 5}'],
  ["node's own rendering of an object", "{ password: 'HIDE', host: 'h' }", "{ password: [redacted], host: 'h' }"],
  ["an authorization header", "authorization: Bearer HIDEHIDE1234 sent", "authorization: Bearer [redacted] sent"],
  ["a key by its shape", "refused sk-ant-api03-0123456789abcdefHIDE today", "refused [redacted] today"],
  ["a JWT", `got ${JWT}.`, "got [redacted]."],
  ["a private key", "-----BEGIN PRIVATE KEY-----\nHIDE\nHIDE\n-----END PRIVATE KEY----- after", "[redacted] after"],
  ["a private key cut short", "x -----BEGIN RSA PRIVATE KEY-----\nHIDE", "x [redacted]"],
])("takes out %s", (_name, text, shown) => {
  expect(controlPlane(text)).toBe(shown);
  expect(app(text)).toBe(shown);
});

it.each([
  "usage: readiness-report.ts snapshot | streak --dev-sha <40 hex>",
  "could not read the token: the file is missing",
  "password authentication failed for user \"postgres\"",
  "ENOENT: no such file or directory, open '/home/u/.fleet-readiness/runs'",
  "http://127.0.0.1:8080/api/state answered 503 at a@example.com",
])("leaves a plain sentence alone: %s", (text) => {
  expect(controlPlane(text)).toBe(text);
  expect(app(text)).toBe(text);
});
