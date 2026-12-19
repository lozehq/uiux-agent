import type { HostStackProfile } from "@uiux-agent/schema";
import type { GenerationTraceRecorder } from "./recorder.js";

/** The "rendering" design entry for a page that mounts mother components natively; shared by both synthesis modes. */
export interface HostMountRenderingTrace {
  /** Runtime kind of every mounted node, one entry per node. */
  kinds: string[];
  hostStack?: HostStackProfile;
  tailwind: boolean;
  /** Extra sentence for the reason, e.g. what the model wrote itself. */
  extraReason?: string;
}

export function traceHostMountRendering(trace: GenerationTraceRecorder, rendering: HostMountRenderingTrace): void {
  const counts = rendering.kinds.reduce<Record<string, number>>((acc, kind) => {
    acc[kind] = (acc[kind] ?? 0) + 1;
    return acc;
  }, {});
  const summary = Object.entries(counts).map(([kind, count]) => `${count} ${kind}`).join(", ");
  trace.design({
    aspect: "rendering",
    value: `host-stack native mount (${rendering.kinds.length} node(s): ${summary})`,
    source: "host-stack",
    reason: `The host stack is ${rendering.hostStack?.framework ?? "set"}, so each picked component's own source, styles and motion are compiled into the preview and mounted with its runtime. Sample props come from the component's props type and the node copy.${rendering.tailwind ? " Tailwind classes are generated in the page by the Tailwind browser runtime." : ""}${rendering.extraReason ? ` ${rendering.extraReason}` : ""}`,
  });
}
