import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { domePreviewImages } from "./preview-image-fixtures.js";
import { gsapReactBitsFixtures } from "./preview-gsap-fixtures.js";

// WebGL texture uploads need intrinsic image dimensions, not just a viewBox.
// Keep these local inputs separate from the original gallery assets.
const oglImages = domePreviewImages.map(({ src, alt }, index) => {
  const svg = decodeURIComponent(src.slice(src.indexOf(",") + 1));
  const sized = svg.replace("<svg ", '<svg width="600" height="480" ');
  return {
    src: "data:image/svg+xml," + encodeURIComponent(sized),
    alt,
    title: ["Coastal light", "Twilight", "Forest ridge", "Desert sun"][index],
  };
});

const oglStage = `<div className="w-full min-w-0" style={{ height: "min(640px, 82dvh)" }}>
  <Component {...props} />
</div>`;

/** Keyed by verified React Bits registry families, shared across their published variants. */
export const reactBitsPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  ...gsapReactBitsFixtures,
  EvilEye: {
    props: {},
    render: oglStage,
  },
  DitherVeil: {
    props: { src: oglImages[0]!.src },
    render: oglStage,
  },
  RippleDistortion: {
    props: { src: oglImages[1]!.src },
    render: oglStage,
  },
  FlexCarousel: {
    props: { items: oglImages, captions: true, cardHeight: 0.44 },
    render: oglStage,
  },
  Aurora: {
    // The shader uses h-full; its height prop controls the effect, not the DOM surface.
    props: {},
    render: `<div className="w-full min-w-0" style={{ height: "clamp(240px, 72dvh, 640px)" }}><Component {...props} /></div>`,
  },
  DomeGallery: {
    // Keep action registration and controller lookup in the same local dependency graph.
    dependencies: { "@use-gesture/react": "10.3.1" },
    props: {
      images: domePreviewImages,
      // Let the original geometry fit small previews; its default minRadius is 600px.
      minRadius: 180,
      openedImageWidth: "min(320px, 80vw)",
      openedImageHeight: "min(360px, 65dvh)",
    },
    // The dome, stage and viewer all fill this measured parent, including inspector frames.
    render: `<div className="w-full min-w-0" style={{ height: "min(640px, 82dvh)" }}><Component {...props} /></div>`,
  },
  CallChip: {
    // Its authored surface is dark even on a light page. Keep the surface, status, and
    // glyph animations intact; give currentColor-based labels a readable foreground.
    props: { color: "#fafafa" },
  },
  // These components have a usable authored sample. The generic object arrays are not
  // valid string items, React children, or a numeric column count.
  DriftWall: {
    // Supply local sample tiles through its real image prop; the upstream photo
    // host isn't required to see the wall move in the Studio preview.
    props: {
      // The original wall is height:100% and needs a measured host surface.
      style: { height: "clamp(160px, 82dvh, 480px)" },
      items: Array.from({ length: 10 }, (_, i) => {
        const palette = ["#172027", "#514e67", "#193e43", "#49312c", "#b2a58e"];
        const background = palette[i % palette.length];
        const accent = palette[(i + 2) % palette.length];
        const x = 100 + (i * 53) % 360;
        const y = 70 + (i * 37) % 190;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400"><rect width="600" height="400" fill="${background}"/><path d="M0 310 235 95 475 400H0Z" fill="${accent}"/><circle cx="${x}" cy="${y}" r="82" fill="#e3d7c3" opacity=".8"/><path d="M390 0v400M455 0v400M520 0v400" stroke="#fff" opacity=".18"/></svg>`;
        return { image: "data:image/svg+xml," + encodeURIComponent(svg), title: "Study " + (i + 1) };
      }),
    },
  },
  LineSidebar: {},
  OptionWheel: {},
  Stack: {},
  ScrollVelocity: {
    // The author accepts React children here; their empty default is invisible.
    props: { texts: ["React Bits", "Scroll velocity"], gap: 24 },
  },
  ThoughtLine: {
    props: { steps: ["Read the request", "Compare components", "Prepare a preview"] },
  },
};
