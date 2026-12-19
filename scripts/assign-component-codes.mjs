#!/usr/bin/env node
/**
 * Idempotently assigns permanent `<CATEGORY>-<SOURCE>-<NNNN>` component codes
 * (e.g. `BTN-SHADCN-0001`) to every row in `style-library/catalog.sqlite`.
 *
 * Existing non-null `component_code` values are preserved so published codes
 * never drift when new components are synced later.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const dbPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(rootDir, "style-library", "catalog.sqlite");

const CATEGORY_CODE_PREFIXES = {
  "ui-primitives": "UI",
  "buttons-controls": "BTN",
  "overlays-feedback": "OVL",
  "forms-inputs": "FRM",
  "cards-showcase": "CRD",
  "blocks-layouts": "BLK",
  "motion-micro": "MOT",
  "backgrounds-fx": "BG",
  "icons-graphics": "ICO",
  "ai-agent": "AI",
  "navigation-dock": "NAV",
  "data-charts": "DAT",
  "text-motion": "TXT",
  "commerce-pricing": "PRC",
  "feature-showcase": "FTR",
  "hero-landing": "HRO",
  "navigation-command": "CMD",
  "workspace-workflow": "WRK",
};

function getCategoryPrefix(category) {
  if (CATEGORY_CODE_PREFIXES[category]) return CATEGORY_CODE_PREFIXES[category];
  const fallback = String(category ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 4);
  return fallback.length >= 2 ? fallback : "CMP";
}

function normalizeSourceCode(sourceId) {
  const normalized = String(sourceId ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "");
  return normalized || "SRC";
}

function main() {
  if (!existsSync(dbPath)) {
    console.error(`[assign-component-codes] Database not found: ${dbPath}`);
    process.exit(1);
  }

  const db = new DatabaseSync(dbPath, { timeout: 10000 });
  try {
    const cols = db.prepare("PRAGMA table_info(components)").all();
    const hasCol = cols.some((c) => c.name === "component_code");
    if (!hasCol) {
      db.exec("ALTER TABLE components ADD COLUMN component_code TEXT");
    }

    // Track max sequence number already assigned per `<CAT>-<SOURCE>` prefix
    const maxSeqByPrefix = new Map();
    const usedCodes = new Set();
    const existingRows = db
      .prepare("SELECT component_code FROM components WHERE component_code IS NOT NULL AND component_code != ''")
      .all();

    for (const row of existingRows) {
      const code = String(row.component_code).trim().toUpperCase();
      usedCodes.add(code);
      const match = /^([A-Z0-9]+-[A-Z0-9]+)-(\d+)$/.exec(code);
      if (match) {
        const prefix = match[1];
        const seq = Number(match[2]);
        const prev = maxSeqByPrefix.get(prefix) ?? 0;
        if (seq > prev) maxSeqByPrefix.set(prefix, seq);
      }
    }

    const pending = db
      .prepare(
        `SELECT id, category, source_id
         FROM components
         WHERE component_code IS NULL OR component_code = ''
         ORDER BY category ASC, source_id ASC, id ASC`,
      )
      .all();

    const updateStmt = db.prepare(
      "UPDATE components SET component_code = ? WHERE id = ?",
    );

    db.exec("BEGIN IMMEDIATE");
    try {
      let assigned = 0;
      for (const row of pending) {
        const cat = getCategoryPrefix(row.category);
        const src = normalizeSourceCode(row.source_id);
        const prefix = `${cat}-${src}`;
        let seq = (maxSeqByPrefix.get(prefix) ?? 0) + 1;
        let candidate = `${prefix}-${String(seq).padStart(4, "0")}`;
        while (usedCodes.has(candidate)) {
          seq += 1;
          candidate = `${prefix}-${String(seq).padStart(4, "0")}`;
        }
        maxSeqByPrefix.set(prefix, seq);
        usedCodes.add(candidate);
        updateStmt.run(candidate, String(row.id));
        assigned += 1;
      }
      db.exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_components_code ON components(component_code)",
      );
      db.exec("COMMIT");

      const stats = db
        .prepare(
          `SELECT
             COUNT(*) AS total,
             COUNT(DISTINCT component_code) AS unique_codes,
             SUM(CASE WHEN component_code IS NULL OR component_code = '' THEN 1 ELSE 0 END) AS missing
           FROM components`,
        )
        .get();

      const samples = db
        .prepare(
          `SELECT component_code, id, category, source_id, title
           FROM components
           WHERE source_id IN ('shadcn', 'magicui', 'reactbits', 'uiux-native')
           GROUP BY source_id
           ORDER BY source_id ASC`,
        )
        .all();

      console.log(
        `[assign-component-codes] Assigned ${assigned} new codes | total=${stats.total} unique=${stats.unique_codes} missing=${stats.missing}`,
      );
      console.log("[assign-component-codes] Samples:", samples);
      if (Number(stats.missing) !== 0 || Number(stats.unique_codes) !== Number(stats.total)) {
        throw new Error("Code uniqueness verification failed!");
      }
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  } finally {
    db.close();
  }
}

main();
