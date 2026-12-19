import type { StyleComponentRecord } from "./catalog.js";
import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { animateRouterFixtures } from "./preview-animate-router-fixtures.js";

const animatedIcon: ReactPreviewFixture = {
  // Native icons remain static unless the caller opts into an animation trigger.
  props: { size: 48, animateOnHover: true },
};

const backgroundSurface: ReactPreviewFixture = {
  props: {},
  // size-full backgrounds need a measured parent in thumbnails and inspectors.
  render: `<div className="relative w-full min-w-0" style={{ height: "min(640px, 82dvh)" }}>
    <Component {...props} />
  </div>`,
};

const backgrounds: Readonly<Record<string, ReactPreviewFixture>> = {
  "backgrounds-bubble": backgroundSurface,
  "backgrounds-fireworks": backgroundSurface,
  "backgrounds-gradient": backgroundSurface,
  "backgrounds-gravity-stars": backgroundSurface,
};

export function getAnimateUiPreviewFixture(
  detail: Pick<StyleComponentRecord, "id" | "sourceId" | "slug">,
): ReactPreviewFixture | undefined {
  if (detail.sourceId !== "animate-ui" || detail.id !== `animate-ui/${detail.slug}`) return undefined;
  if (/^icons-(?:lucide|hugeicons)-/.test(detail.slug)) return animatedIcon;
  if (Object.hasOwn(animateRouterFixtures, detail.slug)) return animateRouterFixtures[detail.slug];
  return Object.hasOwn(backgrounds, detail.slug) ? backgrounds[detail.slug] : undefined;
}
