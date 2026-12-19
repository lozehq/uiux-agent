import { nativeSampleProps } from "./host-sample-data.js";
import type { HostPropsContext, HostPropsSpec } from "./host-props-types.js";

/** Component-specific adaptation using plain prop metadata, never source or AST. */
export function applyNativeProps(
  spec: HostPropsSpec,
  componentId: string | undefined,
  componentName: string | undefined,
  ctx: HostPropsContext,
  booleanProps: string[],
): HostPropsSpec {
  Object.assign(spec.props, nativeSampleProps(componentId, ctx));
  if (componentId === "tuffui/ai-chat" && componentName === "AIChat"
    && booleanProps.includes("sidebarOpen") && spec.callbacks.includes("onSidebarOpenChange")) {
    spec.callbacks = spec.callbacks.filter((name) => name !== "onSidebarOpenChange");
    spec.controlled.push({
      prop: "sidebarOpen", event: "onSidebarOpenChange", initial: true,
      desktopToggle: {
        showLabel: ctx.cjk ? "显示聊天侧栏（宿主）" : "Show chat sidebar (host)",
        hideLabel: ctx.cjk ? "隐藏聊天侧栏（宿主）" : "Hide chat sidebar (host)",
      },
    });
  }
  return spec;
}
