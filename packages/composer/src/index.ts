export * from "./bundler.js";
export * from "./artifact-store.js";
export * from "./claude-composer.js";
export { kimiMessagesFetch } from "./kimi-transport.js";
export * from "./design-brief.js";
export * from "./errors.js";
export * from "./plane-a/planner.js";
export { MAX_SECTIONS, SECTION_LISTS, planSections, promptSummary, promptTitle } from "./plane-a/section-plan.js";
export type { SectionCatalog, SectionPlanResult, SectionSpec } from "./plane-a/section-plan.js";
export * from "./plane-b/compat-solver.js";
export * from "./plane-b/patch-guard.js";
export * from "./plane-b/node-patch.js";
export * from "./plane-b/scoped-css.js";
export * from "./plane-b/synth-engine.js";
export * from "./plane-b/static-markup.js";
export * from "./plane-b/leak-gate.js";
export * from "./plane-b/bundle-gate.js";
export * from "./gates/run-tier1.js";
export { G2_RULES, scanGeneratedScript, scanLeakText } from "./gates/g2-script-rules.js";
export type { G2Code, G2Finding, GateIssue, ScanScriptOptions } from "./gates/g2-script-rules.js";
export { scanGeneratedCss, stripCssComments, tokenCustomProperties } from "./gates/g2-css-token.js";
export type { CssScanInput } from "./gates/g2-css-token.js";
export { SYNTH_WRITE_MOUNT_COPY_TOOL, adoptPreviousMountCopy, applyMountCopy, mountContent, stripFixedEmptyLists, validateMountCopy, withMountCopy } from "./plane-b/mount-copy.js";
export { checkedInRun } from "./checked-in-run.js";
export type { MountCopyIssue } from "./plane-b/mount-copy.js";
export { extractDemoProps } from "./plane-b/demo-props.js";
export type { DemoPropsOptions, DemoPropsResult, DemoValue } from "./plane-b/demo-props.js";
export { MOTHER_GATE_HINT, checkMotherIntegrity, describeMotherIssue, looksLikeUtilityClass, motherIntegrityError, parseStyleRules, readStyleSheet } from "./gates/g-mother.js";
export type { MotherCheckOptions, MotherIssue, MotherRule, StyleRule, StyleSheetReading } from "./gates/g-mother.js";
export { MOUNT_EXCLUSION, PageCssScopeError, flattenPageCss, scopePageCss, scopeSelector, stripMotherViolations } from "./plane-b/page-css-scope.js";
export type { MotherSalvage, PageCssScopeOptions } from "./plane-b/page-css-scope.js";
export { canMountOnHost, prepareHostStack, displayTitle, isEmptyContainer, mountNameFor, sectionCopy } from "./plane-b/host-runtime.js";
export { HOST_BASE_TOKENS_CSS, HOST_TAILWIND_THEME_CSS, LIBRARY_THEME_PREFIX, componentScope, isLibraryThemePath, pageScheme, requestScheme, scopeLibraryTheme } from "./plane-b/library-theme.js";
export { hostDisclosureMarkup } from "./plane-b/host-page.js";
export type { HostPrepareInput, PreparedHostStack, HostFallback, HostNodeMount, HostMountSpec } from "./plane-b/host-runtime.js";
export { reactPropNames, synthesizeReactProps, synthesizeVueProps, vuePropNames } from "./plane-b/host-props.js";
export {
  HOST_RUNTIME_IMPORT,
  HOST_SLOT_TAG,
  buildHostSlotHtml,
  collapseHostSlots,
  collapseNodeMounts,
  expandHostSlotPlaceholders,
  expandPlaceholdersInHtml,
  hasLeftoverPlaceholder,
  hostSlotPlaceholder,
  validateHostSlots,
} from "./plane-b/host-slots.js";
export { drainToolRunner } from "./tool-loop.js";
export type { DrainOptions, DrainResult } from "./tool-loop.js";
export type { HostSlotIssue, HostSlotRule, HostSlotSpec } from "./plane-b/host-slots.js";
export { isAllowedHostPackage, resolveVaultImport } from "./host-bundle.js";
export * from "./export-sanitizer.js";
export { buildHostExport } from "./export/host-export.js";
export type { HostExportInput } from "./export/host-export.js";
export { EXPORT_ROOT, EXPORT_WATERMARK_TOKEN } from "./export/export-types.js";
export type { ExportComponent, ExportFile, ExportFileKind, HostExportPackage } from "./export/export-types.js";
export { privateSourceNames, sanitizeHostExport } from "./export/export-sanitize-files.js";
export type { SanitizedHostExport } from "./export/export-sanitize-files.js";
export { checkHostExport } from "./export/export-gate.js";
export type { HostExportGateInput, HostExportGateResult } from "./export/export-gate.js";
export { isRedistributableLicense } from "./export/export-license.js";
export type { HostExportMode, HostPreparedComponent } from "./plane-b/host-runtime.js";
export * from "./trace/recorder.js";
export * from "./trace/trace-store.js";
