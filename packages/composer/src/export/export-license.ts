/**
 * EXP: which mother-component licenses allow handing their source to a tenant
 * in a Level-2 host export. This is the only place the rule lives; the preview
 * applies it too in export mode, so the preview shows what the export ships.
 *
 * Fail closed: anything not listed (Snippet License, Commons Clause, "free for
 * end products only", unknown or empty) is not redistributed.
 */
const REDISTRIBUTABLE_LICENSES = new Set([
  "internal",
  "mit",
  "apache-2.0",
  "apache 2.0",
  "bsd-2-clause",
  "bsd-3-clause",
  "isc",
  "unlicense",
  "cc0-1.0",
  // Audited scoped MIT annotations from the style library: the shipped part is MIT.
  "mit (core source)",
  "mit (free component source)",
  "mit (react package)",
  "mit (public source)",
  "mit (public react source)",
  "mit (component source)",
  "mit (community code)",
]);

export function isRedistributableLicense(license: string | undefined): boolean {
  if (!license) return false;
  return REDISTRIBUTABLE_LICENSES.has(license.trim().toLowerCase().replace(/\s+/g, " "));
}

/** License name the export records: in-house components without a license string are "internal". */
export function exportLicenseOf(provenance: { originType: string; license?: string | undefined }): string | undefined {
  const license = provenance.license?.trim();
  if (license) return license;
  return provenance.originType === "proprietary" ? "internal" : undefined;
}

export const EXPORT_LICENSE_REASON = "its license does not allow redistributing source";
export const EXPORT_FRAMEWORK_REASON = "it uses another framework than the host";
