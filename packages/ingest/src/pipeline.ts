import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  type EmbeddingProvider,
  NoopEmbeddingProvider,
  type RegistryStore,
} from "@uiux-agent/core";
import {
  type DesignTokenSystem,
  DesignTokenSystemSchema,
  type DualPlaneComponentAsset,
  type PrivateSharedModule,
  type SidecarMetadata,
  SidecarMetadataSchema,
  type SourceFile,
  projectPublicContract,
} from "@uiux-agent/schema";
import {
  type ComponentEnricher,
  HeuristicComponentEnricher,
} from "./enricher.js";
import { parseComponentSource } from "./multi-parser.js";
import { readLicenseTextInDir } from "./license-text.js";

const COMPONENT_EXTENSIONS = new Set([".tsx", ".jsx", ".vue", ".html"]);
const HELPER_EXTENSIONS = new Set([".ts", ".js"]);
const STYLE_EXTENSIONS = new Set([".css", ".scss"]);
const SHARED_DIR_NAMES = new Set(["lib", "utils", "hooks", "shared", "helpers"]);

export interface IngestDirectoryOptions {
  sourceDir: string;
  namespace?: string;
  tokensFile?: string;
  store: RegistryStore;
  enricher?: ComponentEnricher;
  embeddings?: EmbeddingProvider;
  force?: boolean;
  defaultOriginType?: "open-source-curated" | "adapted" | "proprietary";
  defaultSourceRepo?: string;
}

export interface IngestSummary {
  namespace: string;
  ingestedComponents: string[];
  skippedUnchanged: string[];
  ingestedSharedModules: string[];
  tokensUpdated: boolean;
  warnings: string[];
}

function toPosixRel(rootDir: string, absPath: string): string {
  return path.relative(rootDir, absPath).replaceAll("\\", "/");
}

/** Nearest license file from the component's directory up to the source root. */
function componentLicenseText(entryDir: string, sourceDir: string): string | undefined {
  const root = path.resolve(sourceDir);
  let dir = path.resolve(entryDir);
  for (;;) {
    const text = readLicenseTextInDir(dir);
    if (text) return text;
    if (dir === root) return undefined;
    const parent = path.dirname(dir);
    const rel = path.relative(root, parent);
    if (parent === dir || rel.startsWith("..") || path.isAbsolute(rel)) return undefined;
    dir = parent;
  }
}

function walkFiles(rootDir: string): string[] {
  const results: string[] = [];
  function visit(dir: string): void {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === "dist" || entry.startsWith(".")) {
        continue;
      }
      const full = path.join(dir, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        visit(full);
      } else if (stat.isFile()) {
        results.push(full);
      }
    }
  }
  visit(rootDir);
  return results.sort();
}

function sha256(parts: string[]): string {
  const hash = createHash("sha256");
  for (const part of parts) {
    hash.update(part);
    hash.update("\0");
  }
  return hash.digest("hex");
}

function detectLanguage(relPath: string): SourceFile["language"] {
  const ext = path.posix.extname(relPath).slice(1).toLowerCase();
  if (
    ext === "tsx" ||
    ext === "ts" ||
    ext === "jsx" ||
    ext === "js" ||
    ext === "vue" ||
    ext === "html" ||
    ext === "css" ||
    ext === "scss" ||
    ext === "json"
  ) {
    return ext;
  }
  return "ts";
}

function slugifyId(relPath: string): string {
  const dir = path.posix.dirname(relPath);
  const stem = path.posix.basename(relPath, path.posix.extname(relPath));
  const raw = dir && dir !== "." ? dir : stem;
  return raw
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function isSharedHelperPath(relPath: string): boolean {
  const segments = relPath.split("/");
  const firstDir = segments[0]?.toLowerCase();
  if (firstDir && SHARED_DIR_NAMES.has(firstDir)) return true;
  const ext = path.posix.extname(relPath).toLowerCase();
  return HELPER_EXTENSIONS.has(ext) && !relPath.endsWith(".d.ts");
}

function buildEmbeddingText(asset: Omit<DualPlaneComponentAsset, "embeddingText">): string {
  const c = asset.publicContract;
  return [
    `${c.displayName} (${c.name})`,
    `Category: ${c.category} | Tier: ${c.tier} | Framework: ${c.framework}`,
    c.summary,
    `Use cases: ${c.useCases.join("; ")}`,
    `Visual style: ${c.visualTags.join(", ")}`,
    `Interactions: ${c.interactionPrimitives.join(", ")}`,
    `Variants: ${c.variants.join(", ")}`,
    `Customizable: ${c.customizableDimensions.map((d) => `${d.label}: ${d.description}`).join("; ")}`,
  ].join("\n");
}

export async function ingestComponentDirectory(
  options: IngestDirectoryOptions,
): Promise<IngestSummary> {
  const namespace = options.namespace ?? "default";
  const enricher = options.enricher ?? new HeuristicComponentEnricher();
  const embeddings = options.embeddings ?? new NoopEmbeddingProvider();
  const warnings: string[] = [];

  if (!existsSync(options.sourceDir)) {
    throw new Error(`Source directory does not exist: ${options.sourceDir}`);
  }

  const allAbsFiles = walkFiles(options.sourceDir);
  const knownFiles = new Set(
    allAbsFiles.map((abs) => toPosixRel(options.sourceDir, abs)),
  );

  // 1. Ingest Design Tokens if provided
  let tokensUpdated = false;
  if (options.tokensFile && existsSync(options.tokensFile)) {
    const rawTokens = JSON.parse(readFileSync(options.tokensFile, "utf8"));
    const tokens: DesignTokenSystem = DesignTokenSystemSchema.parse({
      ...rawTokens,
      namespace,
      updatedAt: new Date().toISOString(),
    });
    options.store.upsertDesignTokens(tokens);
    tokensUpdated = true;
  }

  // 2. Partition shared helper modules vs UI component entry files
  const ingestedSharedModules: string[] = [];
  const componentEntries: Array<{ absPath: string; relPath: string }> = [];

  for (const absPath of allAbsFiles) {
    const relPath = toPosixRel(options.sourceDir, absPath);
    if (relPath.endsWith(".uiux.json") || relPath.endsWith(".test.ts") || relPath.endsWith(".test.tsx")) {
      continue;
    }

    const ext = path.posix.extname(relPath).toLowerCase();
    if (isSharedHelperPath(relPath) && (HELPER_EXTENSIONS.has(ext) || STYLE_EXTENSIONS.has(ext))) {
      const content = readFileSync(absPath, "utf8");
      const relativeImports: string[] = [];
      for (const m of content.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
        if (m[1]) {
          const resolved = path.posix.normalize(
            path.posix.join(path.posix.dirname(relPath), m[1]),
          );
          relativeImports.push(
            knownFiles.has(`${resolved}.ts`) ? `${resolved}.ts` : resolved,
          );
        }
      }
      const sharedMod: PrivateSharedModule = {
        namespace,
        relativePath: relPath,
        contentHash: sha256([relPath, content]),
        language: detectLanguage(relPath) as PrivateSharedModule["language"],
        content,
        internalDeps: relativeImports,
        updatedAt: new Date().toISOString(),
      };
      options.store.upsertSharedModule(sharedMod);
      ingestedSharedModules.push(relPath);
      continue;
    }

    if (COMPONENT_EXTENSIONS.has(ext)) {
      componentEntries.push({ absPath, relPath });
    }
  }

  // 3. Ingest each component -> AST parse + Enrichment + Dual-Plane Split
  const ingestedComponents: string[] = [];
  const skippedUnchanged: string[] = [];
  const assetsToEmbed: DualPlaneComponentAsset[] = [];

  for (const entry of componentEntries) {
    const entryDir = path.dirname(entry.absPath);
    const stem = path.basename(entry.absPath, path.extname(entry.absPath));
    const entryContent = readFileSync(entry.absPath, "utf8");

    // Collect companion CSS/SCSS and optional sidecar `*.uiux.json`
    const sourceFiles: SourceFile[] = [
      {
        relativePath: entry.relPath,
        language: detectLanguage(entry.relPath),
        role: "entry",
        content: entryContent,
      },
    ];

    let companionCss = "";
    for (const sibling of readdirSync(entryDir)) {
      const sibAbs = path.join(entryDir, sibling);
      if (sibAbs === entry.absPath || !statSync(sibAbs).isFile()) continue;
      const sibExt = path.extname(sibling).toLowerCase();
      if (STYLE_EXTENSIONS.has(sibExt)) {
        const cssContent = readFileSync(sibAbs, "utf8");
        companionCss += `\n${cssContent}`;
        sourceFiles.push({
          relativePath: toPosixRel(options.sourceDir, sibAbs),
          language: detectLanguage(sibling),
          role: "style",
          content: cssContent,
        });
      }
    }

    let sidecar: SidecarMetadata | undefined;
    const sidecarPath = path.join(entryDir, `${stem}.uiux.json`);
    const fallbackSidecarPath = path.join(entryDir, "component.uiux.json");
    const resolvedSidecarPath = existsSync(sidecarPath)
      ? sidecarPath
      : existsSync(fallbackSidecarPath)
        ? fallbackSidecarPath
        : null;

    let sidecarRaw = "";
    if (resolvedSidecarPath) {
      sidecarRaw = readFileSync(resolvedSidecarPath, "utf8");
      sidecar = SidecarMetadataSchema.parse(JSON.parse(sidecarRaw));
    }

    const id = sidecar?.id ?? slugifyId(entry.relPath);
    const licenseText = componentLicenseText(entryDir, options.sourceDir);
    const contentHash = sha256([
      ...sourceFiles.map((f) => `${f.relativePath}:${f.content}`),
      sidecarRaw,
      enricher.mode,
      licenseText ?? "",
    ]);

    if (!options.force) {
      const existingHash = options.store.getContentHash(namespace, id);
      if (existingHash === contentHash) {
        skippedUnchanged.push(id);
        continue;
      }
    }

    const ast = parseComponentSource({
      entryRelPath: entry.relPath,
      content: entryContent,
      companionCss,
      knownFiles,
    });

    const enrichment = await enricher.enrich({
      id,
      ast,
      sourceCode: entryContent,
      companionCss,
      sidecar,
    });

    // Validate unresolved relative imports
    for (const dep of ast.internalDeps) {
      if (!knownFiles.has(dep)) {
        warnings.push(
          `Component "${id}" references unresolved relative import "${dep}"`,
        );
      }
    }

    const nowIso = new Date().toISOString();

    const publicContract = projectPublicContract({
      id,
      namespace,
      name: ast.componentName,
      displayName: enrichment.displayName,
      version: sidecar?.version ?? "1.0.0",
      tier: enrichment.tier,
      category: enrichment.category,
      framework: sidecar?.framework ?? ast.framework,
      styleSystem: sidecar?.styleSystem ?? ast.styleSystem,
      summary: enrichment.summary,
      useCases: enrichment.useCases,
      antiPatterns: enrichment.antiPatterns,
      visualTags: enrichment.visualTags,
      interactionPrimitives: enrichment.interactionPrimitives,
      motionProfile: enrichment.motionProfile,
      propsContract: ast.propsContract,
      events: ast.events,
      slots: ast.slots,
      customizableDimensions: enrichment.customizableDimensions,
      variants: enrichment.variants,
      designTokenRefs: ast.designTokenRefs,
      externalPackageNames: Object.keys(ast.externalDeps).sort(),
      qualityScore: enrichment.qualityScore,
      updatedAt: nowIso,
    });

    const privateVault = {
      id,
      namespace,
      contentHash,
      entryFile: entry.relPath,
      exports: ast.exports,
      sourceFiles,
      internalDeps: ast.internalDeps,
      externalDeps: ast.externalDeps,
      extensionGuide: enrichment.extensionGuide,
      examples: sidecar?.examples ?? [],
      provenance: {
        ...(sidecar?.provenance ?? {
          originType: options.defaultOriginType ?? "open-source-curated",
          ...(options.defaultSourceRepo
            ? { sourceRepo: options.defaultSourceRepo }
            : {}),
        }),
        ...(licenseText && !sidecar?.provenance?.licenseText ? { licenseText } : {}),
      },
      updatedAt: nowIso,
    };

    const embeddingText = buildEmbeddingText({ publicContract, privateVault });
    assetsToEmbed.push({
      publicContract,
      privateVault,
      embeddingText,
    });
  }

  // 4. Optional batch semantic embeddings
  if (assetsToEmbed.length > 0) {
    const vectors = await embeddings.embed(
      assetsToEmbed.map((a) => a.embeddingText),
    );
    for (let i = 0; i < assetsToEmbed.length; i++) {
      const asset = assetsToEmbed[i]!;
      const vec = vectors[i];
      if (vec && vec.length > 0) {
        asset.embeddingVector = vec;
      }
      options.store.upsertDualPlaneAsset(asset);
      ingestedComponents.push(asset.publicContract.id);
    }
  }

  return {
    namespace,
    ingestedComponents,
    skippedUnchanged,
    ingestedSharedModules,
    tokensUpdated,
    warnings,
  };
}
