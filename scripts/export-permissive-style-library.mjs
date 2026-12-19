#!/usr/bin/env node
/**
 * Builds a license-cleared, self-contained permissive `style-library` release archive
 * (`.tar.gz` + `.sha256` + `MANIFEST.json`) from a local `style-library/` directory.
 *
 * Strictly allowlists OSI-compatible permissive licenses (`MIT`, `Apache-2.0`, `ISC`,
 * `BSD-*`, `CC0-1.0`, `Unlicense`, `0BSD`, and documented MIT-scoped source sets) plus
 * the repo's own MIT-licensed `uiux-native` fixtures. Fails closed against any source
 * whose license label or upstream LICENSE file mentions Commons Clause, Non-Commercial,
 * Snippet License, All Rights Reserved, or unverified redistribution terms.
 *
 * Usage:
 *   node scripts/export-permissive-style-library.mjs
 *   node scripts/export-permissive-style-library.mjs --out data/release --version v0.1.0
 *   node scripts/export-permissive-style-library.mjs --require-license-file
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const { values: args } = parseArgs({
  options: {
    "style-library": { type: "string", default: path.join(ROOT_DIR, "style-library") },
    out: { type: "string", default: path.join(ROOT_DIR, "data", "release") },
    version: { type: "string", default: "v0.1.0" },
    "require-license-file": { type: "boolean", default: false },
    "skip-tar": { type: "boolean", default: false },
  },
});

const srcLibDir = path.resolve(args["style-library"]);
const srcDbPath = path.join(srcLibDir, "catalog.sqlite");
const srcSourcesDir = path.join(srcLibDir, "sources");
const outDir = path.resolve(args.out);
const version = args.version;
const requireLicenseFile = Boolean(args["require-license-file"]);

if (!existsSync(srcDbPath) || !existsSync(srcSourcesDir)) {
  console.error(`Missing style-library at ${srcLibDir}`);
  process.exit(1);
}

const ALLOWED_EXACT_LICENSES = new Set([
  "MIT",
  "Apache-2.0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "CC0-1.0",
  "Unlicense",
  "0BSD",
  "MIT (core source)",
  "MIT (free component source)",
  "MIT (React package)",
  "MIT (public source)",
  "MIT (public React source)",
  "MIT (component source)",
  "MIT (Community code)",
]);

const FORBIDDEN_LICENSE_TEXT_RE =
  /commons clause|non-?commercial|no redistribution|cannot redistribute|all rights reserved|snippet license/i;

function classifySource(sourceId, sourceDir, declaredLicense) {
  // Our own demo fixtures in fixtures/components are MIT-licensed.
  if (sourceId === "uiux-native" && declaredLicense === "Internal") {
    return { allowed: true, effectiveLicense: "MIT", reason: "Repository fixtures/components (MIT)" };
  }
  if (!ALLOWED_EXACT_LICENSES.has(declaredLicense)) {
    return {
      allowed: false,
      effectiveLicense: declaredLicense || "(empty)",
      reason: `License "${declaredLicense || "(empty)"}" is not on permissive allowlist`,
    };
  }
  if (!existsSync(sourceDir)) {
    return { allowed: false, effectiveLicense: declaredLicense, reason: "Missing source directory on disk" };
  }

  const licFiles = readdirSync(sourceDir).filter((name) => {
    if (!/license|copying|notice/i.test(name)) return false;
    return statSync(path.join(sourceDir, name)).isFile();
  });

  for (const lf of licFiles) {
    const content = readFileSync(path.join(sourceDir, lf), "utf8");
    const hit = FORBIDDEN_LICENSE_TEXT_RE.exec(content);
    if (hit) {
      return {
        allowed: false,
        effectiveLicense: declaredLicense,
        reason: `Restricted phrase "${hit[0]}" found in ${lf}`,
      };
    }
  }

  if (requireLicenseFile && licFiles.length === 0) {
    return {
      allowed: false,
      effectiveLicense: declaredLicense,
      reason: "No local LICENSE file present (--require-license-file enabled)",
    };
  }

  return {
    allowed: true,
    effectiveLicense: declaredLicense,
    hasLocalLicenseFile: licFiles.length > 0,
    licenseFiles: licFiles,
  };
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

function countFiles(dir) {
  let count = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFiles(full);
    else if (entry.isFile()) count++;
  }
  return count;
}

const archiveStem = `oculi-style-library-permissive-${version}`;
const stageRoot = path.join(outDir, archiveStem);
const stageLibDir = path.join(stageRoot, "style-library");
const stageSourcesDir = path.join(stageLibDir, "sources");

rmSync(stageRoot, { recursive: true, force: true });
mkdirSync(stageSourcesDir, { recursive: true });

const srcDb = new DatabaseSync(srcDbPath, { readOnly: true });
const sourceRows = srcDb
  .prepare(
    `SELECT source_id, MAX(source_name) AS source_name, MAX(license) AS license, MAX(homepage) AS homepage, COUNT(*) AS components
     FROM components
     GROUP BY source_id
     ORDER BY source_id ASC`,
  )
  .all();

const includedSources = [];
const excludedSources = [];

for (const row of sourceRows) {
  const sourceId = String(row.source_id);
  const declaredLicense = String(row.license ?? "");
  const sourceDir = path.join(srcSourcesDir, sourceId);
  const check = classifySource(sourceId, sourceDir, declaredLicense);
  if (check.allowed) {
    includedSources.push({
      sourceId,
      name: String(row.source_name ?? sourceId),
      declaredLicense,
      effectiveLicense: check.effectiveLicense,
      homepage: String(row.homepage ?? ""),
      components: Number(row.components),
      hasLocalLicenseFile: sourceId === "uiux-native" ? true : Boolean(check.hasLocalLicenseFile),
    });
  } else {
    excludedSources.push({
      sourceId,
      name: String(row.source_name ?? sourceId),
      declaredLicense,
      homepage: String(row.homepage ?? ""),
      components: Number(row.components),
      reason: check.reason,
    });
  }
}

console.log(`Included sources: ${includedSources.length}, Excluded sources: ${excludedSources.length}`);

// Copy allowed source directories preserving upstream LICENSE files.
for (const src of includedSources) {
  const from = path.join(srcSourcesDir, src.sourceId);
  const to = path.join(stageSourcesDir, src.sourceId);
  cpSync(from, to, { recursive: true });
  if (src.sourceId === "uiux-native") {
    const repoFixtureLicense = path.join(ROOT_DIR, "fixtures", "components", "LICENSE");
    if (existsSync(repoFixtureLicense)) {
      cpSync(repoFixtureLicense, path.join(to, "LICENSE.upstream.txt"));
    }
  }
}

// Create a clean filtered SQLite catalog with ONLY included sources.
// Read from srcDb (readOnly, WAL-aware) and write into a fresh standalone dstDb so the
// source catalog is never modified and SQLite never rejects ATTACH on a read-only handle.
const dstDbPath = path.join(stageLibDir, "catalog.sqlite");
rmSync(dstDbPath, { force: true });
const schemaRows = srcDb
  .prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND type IN ('table', 'index', 'trigger')")
  .all();
const colRows = srcDb.prepare("PRAGMA table_info(components)").all();
const colNames = colRows.map((c) => `"${String(c.name)}"`).join(", ");
const colPlaceholders = colRows.map(() => "?").join(", ");
const includedIds = includedSources.map((s) => s.sourceId);
const idPlaceholders = includedIds.map(() => "?").join(", ");
const filteredRows = srcDb
  .prepare(`SELECT ${colNames} FROM components WHERE source_id IN (${idPlaceholders})`)
  .all(...includedIds);
const rawColKeys = colRows.map((c) => String(c.name));
const licenseColIdx = rawColKeys.indexOf("license");
const sourceIdColIdx = rawColKeys.indexOf("source_id");
srcDb.close();

const dstDb = new DatabaseSync(dstDbPath);
const ftsTables = schemaRows.filter((item) => item.type === "table" && /USING fts5/i.test(String(item.sql)));
const ftsNames = new Set(ftsTables.map((f) => String(f.name)));
dstDb.exec("BEGIN");
for (const item of schemaRows) {
  if (item.type !== "table") continue;
  const tableName = String(item.name);
  // Skip FTS5 shadow tables; SQLite recreates them when the virtual table is defined.
  if ([...ftsNames].some((fts) => tableName !== fts && tableName.startsWith(`${fts}_`))) continue;
  dstDb.exec(String(item.sql));
}
const insertStmt = dstDb.prepare(`INSERT INTO components (${colNames}) VALUES (${colPlaceholders})`);
for (const row of filteredRows) {
  const vals = rawColKeys.map((k, idx) => {
    if (idx === licenseColIdx && sourceIdColIdx >= 0 && row[rawColKeys[sourceIdColIdx]] === "uiux-native") {
      return "MIT";
    }
    return row[k];
  });
  insertStmt.run(...vals);
}
for (const fts of ftsTables) {
  dstDb.exec(`INSERT INTO "${fts.name}"("${fts.name}") VALUES('rebuild')`);
}
for (const item of schemaRows) {
  if (item.type === "index" && ![...ftsNames].some((fts) => String(item.name).startsWith(fts))) {
    dstDb.exec(String(item.sql));
  } else if (item.type === "trigger") {
    dstDb.exec(String(item.sql));
  }
}
dstDb.exec("COMMIT");

const exportedCountRow = dstDb.prepare("SELECT COUNT(*) AS cnt, COUNT(DISTINCT source_id) AS libs FROM components").get();
const quickCheck = dstDb.prepare("PRAGMA quick_check").get();
if (String(quickCheck?.quick_check) !== "ok") {
  dstDb.close();
  throw new Error(`Exported SQLite quick_check failed: ${JSON.stringify(quickCheck)}`);
}
dstDb.exec("VACUUM");
dstDb.close();

const totalFilesCopied = countFiles(stageSourcesDir);
const manifest = {
  archive: `${archiveStem}.tar.gz`,
  version,
  generatedAt: new Date().toISOString(),
  policy: "Permissive OSI-compatible allowlist only (Commons Clause, Open Registry, Free Tier, and custom snippet licenses excluded).",
  totals: {
    includedSources: Number(exportedCountRow.libs),
    includedComponents: Number(exportedCountRow.cnt),
    excludedSources: excludedSources.length,
    excludedComponents: excludedSources.reduce((sum, s) => sum + s.components, 0),
    copiedFiles: totalFilesCopied,
  },
  includedSources,
  excludedSources,
};

writeFileSync(path.join(stageRoot, "MANIFEST.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
writeFileSync(
  path.join(stageRoot, "README.txt"),
  [
    `OCULI / UIUX-Agent Permissive Style Library Snapshot (${version})`,
    "",
    `Included: ${manifest.totals.includedSources} libraries / ${manifest.totals.includedComponents} components`,
    `Excluded (non-OSI / Commons Clause / unverified): ${manifest.totals.excludedSources} libraries / ${manifest.totals.excludedComponents} components`,
    "",
    "Extract the `style-library/` folder into the root of your uiux-agent checkout, then run:",
    "  pnpm dev:studio",
    "",
    "All upstream licenses retained inside each source folder remain the property of their respective authors.",
    "See MANIFEST.json for the exact inclusion/exclusion audit.",
  ].join("\n") + "\n",
  "utf8",
);

if (!args["skip-tar"]) {
  const tarPath = path.join(outDir, `${archiveStem}.tar.gz`);
  rmSync(tarPath, { force: true });
  execFileSync("tar", ["-czf", tarPath, "-C", outDir, archiveStem], { stdio: "inherit" });
  const digest = await sha256File(tarPath);
  const tarSizeMB = (statSync(tarPath).size / (1024 * 1024)).toFixed(2);
  writeFileSync(path.join(outDir, `${archiveStem}.tar.gz.sha256`), `${digest}  ${archiveStem}.tar.gz\n`, "utf8");
  writeFileSync(path.join(outDir, `${archiveStem}.manifest.json`), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  rmSync(stageRoot, { recursive: true, force: true });
  console.log(`EXPORTED=${tarPath} (${tarSizeMB} MB) SHA256=${digest}`);
} else {
  console.log(`STAGED=${stageRoot}`);
}
