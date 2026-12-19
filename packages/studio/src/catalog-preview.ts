import { getReactBitsVariant } from "./reactbits-variants.js";

export const WEB_FRAMEWORKS = ["react", "vue", "html-css"];
export const SUPPORT_REGISTRY_TYPES = ["registry:file", "registry:lib", "registry:hook", "registry:style", "registry:theme", "registry:font"];

const VISUAL_EXTENSIONS: Record<string, string[]> = {
  react: [".tsx", ".jsx"],
  vue: [".vue"],
  "html-css": [".html", ".htm"],
};
const FILE_PATH_FIELDS = ["fileName", "sourcePath", "originalPath"] as const;

interface PreviewRecord {
  sourceId: string;
  name: string;
  slug: string;
  sourceUrl?: string;
  framework: string;
  kind: string;
  registryType: string;
  sourceOnly?: boolean;
  files: Array<{ fileName: string; sourcePath?: string; originalPath: string }>;
}

/** Metadata-level visual entry eligibility, not proof of compilation or browser quality. */
export function isPreviewCandidate(record: PreviewRecord): boolean {
  if (record.sourceOnly || record.kind === "lib" || SUPPORT_REGISTRY_TYPES.includes(record.registryType) || getReactBitsVariant(record)?.sound) return false;
  const extensions = VISUAL_EXTENSIONS[record.framework] ?? [];
  return record.files.some(file => FILE_PATH_FIELDS.some(field =>
    extensions.some(extension => file[field]?.toLowerCase().endsWith(extension))));
}

/** Use the same extension vocabulary for filtering before pagination. */
export function visualEntrySql(alias = "c"): string {
  const branches = Object.entries(VISUAL_EXTENSIONS).map(([framework, extensions]) => {
    const paths = FILE_PATH_FIELDS.flatMap(field => extensions.map(extension =>
      `LOWER(json_extract(file.value, '$.${field}')) GLOB '*${extension}'`));
    return `(${alias}.framework = '${framework}' AND EXISTS (SELECT 1 FROM json_each(${alias}.files_json) file WHERE ${paths.join(" OR ")}))`;
  });
  return `(${branches.join(" OR ")})`;
}

/** Exact published Sound<alphanumeric>-(TS|JS) identity, matching getReactBitsVariant. */
function soundPublicationSql(alias: string): string {
  return `(${alias}.source_id = 'reactbits' AND ${alias}.slug = LOWER(${alias}.name)
    AND ${alias}.source_url = 'https://reactbits.dev/r/' || ${alias}.name || '.json'
    AND SUBSTR(${alias}.name, 1, 5) = 'Sound'
    AND SUBSTR(${alias}.name, -3) IN ('-TS', '-JS')
    AND LENGTH(${alias}.name) > 8
    AND SUBSTR(${alias}.name, 6, LENGTH(${alias}.name) - 8) NOT GLOB '*[^A-Za-z0-9]*')`;
}

export function previewCandidateSql(hasSourceOnlyColumn: boolean, alias = "c"): string {
  return `(${hasSourceOnlyColumn ? `${alias}.source_only = 0 AND ` : ""}${alias}.kind != 'lib'
    AND ${alias}.registry_type NOT IN (${SUPPORT_REGISTRY_TYPES.map(type => `'${type}'`).join(",")})
    AND ${soundPublicationSql(alias)} IS NOT TRUE AND ${visualEntrySql(alias)})`;
}
