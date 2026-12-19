/** Only explicit, non-clipping scroll values on proven page-owned containers. */
export function isPageScroll(property: string, value: string): boolean {
  const values = value.trim().toLowerCase().split(/\s+/);
  return /^overflow(?:-[xy])?$/.test(property)
    && values.length >= 1 && values.length <= (property === "overflow" ? 2 : 1)
    && values.every(item => item === "auto" || item === "scroll");
}

/** Deleting these declarations may change visibility, reachability or interaction state. */
export function isBehavioralCss(property: string): boolean {
  return /^(display|position|(?:min-|max-)?(?:width|height|inline-size|block-size)|inset(?:-[a-z-]+)?|top|right|bottom|left|z-index|overflow(?:-[a-z-]+)?|visibility|pointer-events|transform(?:-[a-z-]+)?|translate|rotate|scale|clip(?:-[a-z-]+)?|content|animation(?:-[a-z-]+)?|grid(?:-[a-z-]+)?|flex(?:-[a-z-]+)?)$/.test(property.toLowerCase());
}
