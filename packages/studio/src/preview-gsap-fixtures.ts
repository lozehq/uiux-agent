import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { domePreviewImages } from "./preview-image-fixtures.js";

// WebGL textures need intrinsic SVG dimensions; keep these caller inputs local.
const images = domePreviewImages.map(image => ({
  ...image,
  src: "data:image/svg+xml," + encodeURIComponent(
    decodeURIComponent(image.src.slice(image.src.indexOf(",") + 1)).replace("<svg ", '<svg width="600" height="480" '),
  ),
}));
const imageItems = images.map(({ src, alt }, index) => ({ image: src, alt, label: `Study ${index + 1}` }));
const measuredStage = `<div className="relative w-full min-w-0 overflow-hidden" style={{ height: "min(480px, 82dvh)" }}>
  <Component {...props} />
</div>`;

/** Shared only by verified React Bits registry variants of these GSAP families. */
export const gsapReactBitsFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  AccordionGallery: {
    props: { items: imageItems, height: 180, gap: 6 },
    // The native mobile layout stacks panels; keep every panel reachable in a thumbnail.
    render: `<div className="w-full min-w-0 overflow-auto" style={{ maxHeight: "82dvh" }}><Component {...props} /></div>`,
  },
  DepthCarousel: {
    props: { items: imageItems, cardWidth: 120, cardHeight: 130, className: "!min-h-0" },
    render: measuredStage,
  },
  ImageTrail: {
    props: { items: images.map(image => image.src), size: 100 },
    render: measuredStage,
  },
  MorphSlider: {
    props: { items: images.map(({ src }, index) => ({ image: src, caption: `Study ${index + 1}` })) },
    render: measuredStage,
  },
  MaskedHeading: {
    props: { src: images[0]!.src, text: "Motion studies" },
  },
  StaggeredMenu: {
    props: {
      logoUrl: images[0]!.src,
      items: [
        { label: "Overview", ariaLabel: "Open overview", link: "#overview" },
        { label: "Studies", ariaLabel: "Open studies", link: "#studies" },
        { label: "Contact", ariaLabel: "Open contact", link: "#contact" },
      ],
      displaySocials: false,
    },
    render: measuredStage,
  },
};

export const gsapObsidianFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "obsidianui/draggable-marquee": {
    props: {
      items: images.map(image => ({ ...image, width: 160, height: 128, imageClassName: "object-cover" })),
    },
  },
  "obsidianui/hover-img": {
    props: {
      isContained: true,
      compact: true,
      projects: images.slice(0, 3).map(({ src }, index) => ({
        title: `Study ${index + 1}`, label: "Local image", imageSrc: src,
      })),
    },
  },
};
