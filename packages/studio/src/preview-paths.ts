import path from "node:path";

const codeExtensions = [".tsx", ".ts", ".jsx", ".js"];

/** Match both @/lib/foo and registry metadata recorded as @lib/foo. */
export function normalizeRegistryPath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\/+/, "").replace(/^[@~]\/?/, "");
}

export function isRegistryImport(specifier: string): boolean {
  return /^(?:\.{1,2}\/|\/|[@~]\/|@(?:components|hooks|lib|registry|ui|utils)\/|@repo\/(?:elements|shadcn-ui)\/)/.test(specifier);
}

export function registryImportCandidates(specifier: string, importer?: string): string[] {
  const isRelative = /^\.{1,2}\//.test(specifier);
  if (isRelative && !importer) return [];

  const resolved = isRelative
    ? normalizeRegistryPath(
        path.posix.join("/", path.posix.dirname(normalizeRegistryPath(importer!)), specifier),
      )
    : normalizeRegistryPath(specifier)
      .replace(/^repo\/elements\//, "packages/elements/src/")
      .replace(/^repo\/shadcn-ui\//, "packages/shadcn-ui/");
  const roots = isRelative || resolved.startsWith("src/")
    ? [resolved]
    : [resolved, `src/${resolved}`];

  return roots.flatMap((base) => {
    // TS registries sometimes use the emitted JS extension in source imports.
    if (/\.jsx?$/.test(base)) {
      const stem = base.replace(/\.jsx?$/, "");
      return [base, `${stem}.tsx`, `${stem}.ts`];
    }
    if (/\.(?:tsx?|mjs|cjs|mts|cts|json|css|svg)$/.test(base)) return [base];
    return [
      base,
      ...codeExtensions.map((ext) => `${base}${ext}`),
      ...codeExtensions.map((ext) => `${base}/index${ext}`),
    ];
  });
}

/** One module identity per synced file, regardless of alias spelling or entrypoint. */
export function registryVirtualPath(sourceId: string, slug: string, fileName: string): string {
  return `/vault/${sourceId}/${slug}/${fileName}`;
}
