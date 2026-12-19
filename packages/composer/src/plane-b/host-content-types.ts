import type { BlueprintNode, NodeOverride, PublicComponentContract } from "@uiux-agent/schema";
import type { HostPropsSpec } from "./host-props-types.js";

/** Only the component data needed to fill a single node; no modules or compiler state. */
export interface HostContentComponent {
  kind: "react" | "vue" | "html";
  propsSource?: string;
  mountName: string;
  examples: Array<{ title: string; code: string }>;
  slotNames: string[];
  typeSources: string[];
  localAssets: boolean;
}

export type HostContentContract = Pick<PublicComponentContract, "id" | "category" | "name">;
export type HostContentNode = Pick<BlueprintNode, "title" | "region" | "variant">;

export interface HostContentInput {
  pageTitle: string;
  pageSummary: string;
  lang: string;
  /** The override for this node only, already selected by the caller. */
  override?: NodeOverride;
  privatePaths?: string[];
  scheme?: "light" | "dark";
}

export interface HostMountSpec extends HostPropsSpec {
  /** HTML components: text for `data-slot` elements. */
  slots?: Record<string, string>;
  /** Label of the button that opens a component whose open state starts false. */
  label?: string;
  /** Page color scheme, applied by the mount runtime. */
  scheme?: "light" | "dark";
}

/** Author demo values, generated placeholders, or unchanged native defaults. */
export type HostContentSource = "demo" | "placeholder" | "defaults";

export interface HostNodeContent {
  spec: HostMountSpec;
  content: HostContentSource;
}

export interface HostNodeMount extends HostNodeContent {
  kind: HostContentComponent["kind"];
}
