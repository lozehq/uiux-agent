/** Visible copy and explicit variant used when filling component props. */
export interface HostPropsContext {
  /** Visible heading for the section (never the component's own name). */
  title: string;
  summary: string;
  variant?: string;
  /** Page language is Chinese or Japanese: placeholders are written in Chinese. */
  cjk: boolean;
}

export interface HostPropsCoreOptions {
  /** Other script files of the component (shared types such as `types.ts`), for nested type names. */
  typeSources?: string[];
  /** Optional image lists are emptied when their local assets are not shipped. */
  localAssets?: boolean;
}

export interface HostPropsOptions extends HostPropsCoreOptions {
  /** Private adapter identity; never infer asset-specific behavior from its name alone. */
  componentId?: string;
}

export interface ControlledProp {
  prop: string;
  event: string;
  initial: boolean;
  /** Host-owned desktop control outside the mother; mobile keeps its native drawer. */
  desktopToggle?: { showLabel: string; hideLabel: string };
}

export interface HostPropsSpec {
  props: Record<string, unknown>;
  /** Event callbacks emit their arguments; formatters/render functions stay native. */
  callbacks: string[];
  /** Boolean props paired with an onXChange callback, held in preview state. */
  controlled: ControlledProp[];
}

/** Plain parser output consumed by component adapters; no AST crosses this boundary. */
export interface ParsedHostProps {
  spec: HostPropsSpec;
  booleanProps: string[];
}
