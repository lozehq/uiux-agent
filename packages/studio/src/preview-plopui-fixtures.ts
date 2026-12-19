import type { ReactPreviewFixture } from "./preview-fixtures.js";

const plopIds = [
  "plopui/empty-state",
  "plopui/avatar-example",
  "plopui/button-example",
  "plopui/checkbox-example",
  "plopui/loading-example",
  "plopui/pagination-example",
  "plopui/select-example",
  "plopui/switch-example",
  "plopui/tag-example",
] as const;

const plopStageFixture: ReactPreviewFixture = {
  runInDemo: true,
  props: {},
  setup: `import { PlopProvider } from "@plop-ui/react";`,
  render: `<PlopProvider surface="poster" sound={false} className="w-full max-w-2xl rounded-xl p-6">
    <div className="flex flex-wrap items-center justify-center gap-4">
      <Component {...props} />
    </div>
  </PlopProvider>`,
};

/** Wrap reviewed PlopUI examples in PlopProvider so SVG wobble filters, tokens, and paper surface render authentically. */
export const plopUiPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = Object.fromEntries(
  plopIds.map((id) => [id, plopStageFixture]),
);
