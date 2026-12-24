#!/usr/bin/env -S npx tsx
/**
 * This box's health verdict, as one JSON document on stdout. Read-only.
 *
 *   npx tsx scripts/box-health-report.ts
 *
 * What an app asks before it starts something heavy; Spideryarn's readiness loop
 * is the caller (tools/readiness/box-health.ts). **A change a reader could misread
 * bumps the schema number**, which the reader then refuses. Exit 0 means a document
 * was printed, and its level may be `unknown`.
 */
import { collectHealth, type HealthLevel } from "../tools/fleet/health.js";

export type BoxHealthReport = { schema: 1; kind: "box-health"; collectedAt: string; level: HealthLevel; reasons: string[] };

const { verdict, collectedAt } = collectHealth();
const report: BoxHealthReport = { schema: 1, kind: "box-health", collectedAt, level: verdict.level, reasons: verdict.reasons };
process.stdout.write(`${JSON.stringify(report)}\n`);
