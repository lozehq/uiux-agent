import type { ReactPreviewFixture } from "./preview-fixtures.js";

const palettes = [
  ["#183a46", "#6ab0ad", "#e6c990"],
  ["#36304f", "#ab8ec4", "#f2be9a"],
  ["#20483a", "#a4c290", "#ead5ad"],
  ["#513c32", "#cf9476", "#f0d4ac"],
] as const;
const svgImage = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** Explicit local image inputs: no remote requests, failed-image replacements or mother-source changes. */
export const domePreviewImages = palettes.map(([background, accent, foreground], index) => ({
  src: svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 480">
    <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${background}"/><stop offset="1" stop-color="${accent}"/></linearGradient></defs>
    <rect width="600" height="480" fill="url(#sky)"/>
    <circle cx="${150 + index * 70}" cy="125" r="62" fill="${foreground}"/>
    <path d="M0 380 180 170 380 480H0Z" fill="${background}"/>
    <path d="M190 480 420 210 600 365V480Z" fill="${accent}"/>
    <path d="M0 420Q170 330 350 410T600 390V480H0Z" fill="${foreground}" opacity=".45"/>
    <text x="32" y="450" fill="${foreground}" font-family="sans-serif" font-size="24">Sample study ${index + 1}</text>
  </svg>`),
  alt: `Sample landscape study ${index + 1}`,
}));

const tooltipItems = [
  { id: 1, name: "Sample Avery", designation: "Design review" },
  { id: 2, name: "Sample Rowan", designation: "Frontend review" },
  { id: 3, name: "Sample Quinn", designation: "Product review" },
].map((person, index) => {
  const [background, accent, foreground] = palettes[index]!;
  return {
    ...person,
    image: svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
      <rect width="200" height="200" fill="${accent}"/>
      <path d="M24 200Q28 132 100 132T176 200Z" fill="${background}"/>
      <ellipse cx="100" cy="85" rx="39" ry="48" fill="${foreground}"/>
      <path d="M59 83Q51 29 101 28Q149 29 142 82L129 56Q99 71 70 59Z" fill="${background}"/>
      <circle cx="86" cy="88" r="3" fill="${background}"/><circle cx="115" cy="88" r="3" fill="${background}"/>
      <path d="M88 110Q100 119 112 110" fill="none" stroke="${background}" stroke-width="3" stroke-linecap="round"/>
    </svg>`),
  };
});

export const imagePreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "aceternity/animated-tooltip": {
    exportName: "AnimatedTooltip",
    props: { items: tooltipItems },
    // AnimatedTooltip returns adjacent avatar groups; horizontal composition belongs to its caller.
    render: `<div className="flex w-full min-w-0 items-center justify-center" style={{ height: "min(280px, 82dvh)" }}><Component {...props} /></div>`,
  },
};
