import { synthesizeReactPropsCore, synthesizeVuePropsCore } from "./host-props-core.js";
import { applyNativeProps } from "./host-props-native.js";
import type { HostPropsContext, HostPropsOptions, HostPropsSpec } from "./host-props-types.js";

export { brandPlaceholder, reactPropNames, vuePropNames } from "./host-props-core.js";
export type { ControlledProp, HostPropsContext, HostPropsOptions, HostPropsSpec } from "./host-props-types.js";

/** Stable React entry: generic prop generation followed by explicit native adaptation. */
export function synthesizeReactProps(
  sourceText: string,
  componentName: string | undefined,
  ctx: HostPropsContext,
  options: HostPropsOptions = {},
): HostPropsSpec {
  const parsed = synthesizeReactPropsCore(sourceText, componentName, ctx, options);
  if (!parsed) return { props: {}, callbacks: [], controlled: [] };
  return applyNativeProps(parsed.spec, options.componentId, componentName, ctx, parsed.booleanProps);
}

/** Stable Vue entry; existing generic generation behavior is unchanged. */
export function synthesizeVueProps(
  scriptText: string,
  ctx: HostPropsContext,
  options: HostPropsOptions = {},
): HostPropsSpec {
  return synthesizeVuePropsCore(scriptText, ctx, options);
}
