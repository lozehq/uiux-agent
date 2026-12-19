import { aiPreviewFixtures } from "./preview-ai-fixtures.js";
import { spectrumPreviewFixtures } from "./preview-spectrum-fixtures.js";
import { assistantMapPreviewFixtures } from "./preview-assistant-map-fixtures.js";
import { assistantSequenceFixtures } from "./preview-assistant-sequence-fixtures.js";
import { assistantRuntimePreviewFixtures } from "./preview-assistant-runtime-fixtures.js";
import { sequencePreviewFixtures, needsSequenceScrollStage } from "./preview-sequence-fixtures.js";
import { structuredPreviewFixtures } from "./preview-structured-fixtures.js";
import { nativeAiPreviewFixtures } from "./preview-native-ai-fixtures.js";
import { tuffuiPreviewFixtures } from "./preview-tuffui-fixtures.js";
import { radixPreviewFixtures, shadcnPreviewStyles } from "./preview-radix-fixtures.js";
import { watermelonPreviewFixtures, needsWatermelonScrollStage } from "./preview-watermelon-fixtures.js";
import { webglPreviewFixtures } from "./preview-webgl-fixtures.js";
import { imagePreviewFixtures } from "./preview-image-fixtures.js";
import { assistantCollectionPreviewFixtures } from "./preview-assistant-collection-fixtures.js";
import { intentPreviewFixtures } from "./preview-intent-fixtures.js";
import { compositionPreviewFixtures } from "./preview-composition-fixtures.js";
import { compoundPreviewFixtures } from "./preview-compound-fixtures.js";
import { dialogPreviewFixtures } from "./preview-dialog-fixtures.js";
import { baseAssemblyFixtures } from "./preview-base-assembly-fixtures.js";
import { classicRadixFixtures } from "./preview-classic-radix-fixtures.js";
import { chartPreviewFixtures } from "./preview-chart-fixtures.js";
import { utilityPreviewFixtures } from "./preview-utility-fixtures.js";
import { goopReactFixtures } from "./preview-goop-react-fixtures.js";
import { chatExampleFixtures } from "./preview-chat-example-fixtures.js";
import { contentPreviewFixtures } from "./preview-content-fixtures.js";
import { hextaPreviewFixtures } from "./preview-hexta-fixtures.js";
import { reactBitsPreviewFixtures } from "./preview-reactbits-fixtures.js";
import { getAnimateUiPreviewFixture } from "./preview-animate-fixtures.js";
import { gsapObsidianFixtures } from "./preview-gsap-fixtures.js";
import { getMarkdownPreviewFixture } from "./preview-markdown-fixtures.js";
import { getIconPreviewFixture } from "./preview-icon-fixtures.js";
import { originCropperFixtures } from "./preview-cropper-assets.js";
import { plopUiPreviewFixtures } from "./preview-plopui-fixtures.js";
import { xyflowPreviewFixtures } from "./preview-xyflow-fixtures.js";
import { collectionPreviewFixtures } from "./preview-collection-fixtures.js";
import { getReactBitsVariant } from "./reactbits-variants.js";
import type { StyleComponentRecord } from "./catalog.js";

export interface ReactPreviewFixture {
  entryFile?: string;
  exportName?: string;
  runInDemo?: boolean;
  props?: Readonly<Record<string, unknown>>;
  setup?: string;
  /** Additional local resources, installed only in this preview's virtual file map. */
  files?: Array<{ path: string; content: string }>;
  /** Explicit runtime versions for a reviewed preview adapter, never written back to the catalog. */
  dependencies?: Readonly<Record<string, string>>;
  /** JSX expression with access to Component, props, React, and the original module (TargetMod). */
  render?: string;
}

// The native Toaster owns the provider, portal and list of Toast roots. A bare
// Toast root cannot render until the manager has supplied a concrete item.
const baseToast: ReactPreviewFixture = {
  exportName: "Toaster",
  setup: `
    function ToastTrigger() {
      const { add } = TargetMod.useToastManager();
      const show = () => add({
        title: "Changes saved", description: "Your layout is up to date.",
        type: "success", timeout: 0,
      });
      const seeded = React.useRef(false);
      React.useEffect(() => {
        if (seeded.current) return;
        seeded.current = true;
        show();
      }, []);
      return <button type="button" className="rounded-md border bg-background px-4 py-2 text-sm text-foreground" onClick={show}>
        Show toast
      </button>;
    }
  `,
  render: `<Component limit={3}>
    <div className="flex w-full justify-center" style={{ paddingBottom: "min(6rem, 40dvh)" }}>
      <ToastTrigger />
    </div>
  </Component>`,
};

const fixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  ...aiPreviewFixtures,
  ...spectrumPreviewFixtures,
  ...assistantMapPreviewFixtures,
  ...assistantSequenceFixtures,
  ...assistantRuntimePreviewFixtures,
  ...sequencePreviewFixtures,
  ...structuredPreviewFixtures,
  ...nativeAiPreviewFixtures,
  ...tuffuiPreviewFixtures,
  ...radixPreviewFixtures,
  ...watermelonPreviewFixtures,
  ...Object.fromEntries(shadcnPreviewStyles.map(style => [`shadcn-base-${style}/toast`, baseToast])),
  "chanhdai/github-stars": {
    exportName: "GitHubStars",
    props: { repo: "chanhdai/chanhdai.com", stargazersCount: 1248 },
    setup: `import { Tooltip as PreviewTooltip } from "@base-ui/react/tooltip";`,
    render: `<PreviewTooltip.Provider delay={0}><Component {...props} /></PreviewTooltip.Provider>`,
  },
  ...webglPreviewFixtures,
  ...imagePreviewFixtures,
  ...assistantCollectionPreviewFixtures,
  ...intentPreviewFixtures,
  ...compositionPreviewFixtures,
  ...compoundPreviewFixtures,
  ...contentPreviewFixtures,
  ...hextaPreviewFixtures,
  ...collectionPreviewFixtures,
  ...dialogPreviewFixtures,
  ...baseAssemblyFixtures,
  ...classicRadixFixtures,
  ...chartPreviewFixtures,
  ...utilityPreviewFixtures,
  ...goopReactFixtures,
  ...chatExampleFixtures,
  ...originCropperFixtures,
  ...plopUiPreviewFixtures,
  ...xyflowPreviewFixtures,
  "prestigeui/command-palette": {},
  "devl/access-pass": {
    exportName: "AccessPass",
    props: {
      request: {
        agent: { name: "Build Agent", role: "Automation" },
        resource: { name: "Build Logs" },
        scope: "Read build logs",
        reason: "Inspect the output of a failed build.",
        fields: [{ label: "Environment", value: "Staging" }],
        risk: "low",
      },
    },
  },
};

export function needsCollectionScrollStage(id: string): boolean {
  return Object.hasOwn(chatExampleFixtures, id) ||
    (id.startsWith("blocks-so/") && Object.hasOwn(compoundPreviewFixtures, id)) ||
    Object.hasOwn(spectrumPreviewFixtures, id) || Object.hasOwn(assistantMapPreviewFixtures, id) ||
    Object.hasOwn(assistantSequenceFixtures, id) || Object.hasOwn(assistantRuntimePreviewFixtures, id) ||
    needsSequenceScrollStage(id) || needsWatermelonScrollStage(id) || id === "devl/phase-builder" ||
    (Object.hasOwn(structuredPreviewFixtures, id) &&
      id !== "cult-ui/bg-animated-gradient" &&
      id !== "cult-ui/collab-avatar" &&
      id !== "cult-ui/collab-toolbar");
}

export function getReactPreviewFixture(
  detail: Pick<StyleComponentRecord, "id" | "sourceId" | "slug" | "name" | "sourceUrl">,
): ReactPreviewFixture | undefined {
  if (Object.hasOwn(fixtures, detail.id)) return fixtures[detail.id];
  const iconFixture = getIconPreviewFixture(detail);
  if (iconFixture) return iconFixture;
  const markdownFixture = getMarkdownPreviewFixture(detail);
  if (markdownFixture) return markdownFixture;
  if (detail.sourceId === "obsidianui" && detail.id === `obsidianui/${detail.slug}` &&
      Object.hasOwn(gsapObsidianFixtures, detail.id)) return gsapObsidianFixtures[detail.id];
  const animateFixture = getAnimateUiPreviewFixture(detail);
  if (animateFixture) return animateFixture;
  const family = getReactBitsVariant(detail)?.family;
  return family && Object.hasOwn(reactBitsPreviewFixtures, family) ? reactBitsPreviewFixtures[family] : undefined;
}
