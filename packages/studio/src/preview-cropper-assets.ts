import ts from "typescript";
import type { ReactPreviewFixture } from "./preview-fixtures.js";

interface CropperSampleSpec {
  readonly comp: number;
  readonly remoteUrl: string;
  readonly width: number;
  readonly height: number;
  readonly title: string;
  readonly palette: readonly [string, string, string, string];
  readonly sunX: number;
  readonly sunY: number;
}

// Explicit width/height keeps naturalWidth/naturalHeight deterministic and
// allows <canvas>.drawImage() + toBlob() without remote fetches or CORS tainting.
const cropperSamples: readonly CropperSampleSpec[] = [
  {
    comp: 555,
    remoteUrl: "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-01_bcxaic.jpg",
    width: 1200,
    height: 900,
    title: "Alpine Ridge",
    palette: ["#102a43", "#2b6cb0", "#f6ad55", "#fefcbf"],
    sunX: 880,
    sunY: 220,
  },
  {
    comp: 556,
    remoteUrl: "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-02_a2xwtd.jpg",
    width: 1280,
    height: 720,
    title: "Coastal Horizon",
    palette: ["#134e4a", "#0d9488", "#99f6e4", "#fef3c7"],
    sunX: 340,
    sunY: 190,
  },
  {
    comp: 557,
    remoteUrl: "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-03_uym8r0.jpg",
    width: 1200,
    height: 900,
    title: "Cobalt Valley",
    palette: ["#1e1b4b", "#4338ca", "#818cf8", "#e0e7ff"],
    sunX: 740,
    sunY: 240,
  },
  {
    comp: 558,
    remoteUrl: "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-04_jflxhw.jpg",
    width: 1200,
    height: 900,
    title: "Dusk Dunes",
    palette: ["#27272a", "#713f12", "#f59e0b", "#fef08a"],
    sunX: 600,
    sunY: 270,
  },
  {
    comp: 559,
    remoteUrl: "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-05_evczb3.jpg",
    width: 1000,
    height: 1000,
    title: "Studio Square",
    palette: ["#1e293b", "#0f766e", "#5eead4", "#f8fafc"],
    sunX: 500,
    sunY: 280,
  },
  {
    comp: 560,
    remoteUrl: "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-06_dduwky.jpg",
    width: 1000,
    height: 1000,
    title: "Portrait Frame",
    palette: ["#3b0764", "#7e22ce", "#f472b6", "#fce7f3"],
    sunX: 500,
    sunY: 310,
  },
  {
    comp: 561,
    remoteUrl: "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-07_scsejv.jpg",
    width: 1200,
    height: 900,
    title: "Canyon Light",
    palette: ["#451a03", "#c2410c", "#fb923c", "#ffedd5"],
    sunX: 820,
    sunY: 210,
  },
  {
    comp: 562,
    remoteUrl: "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-08_wneftq.jpg",
    width: 1400,
    height: 1000,
    title: "Highland Detail",
    palette: ["#052e16", "#15803d", "#86efac", "#ecfdf5"],
    sunX: 420,
    sunY: 230,
  },
  {
    comp: 563,
    remoteUrl: "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-09_qskkln.jpg",
    width: 1200,
    height: 900,
    title: "Grid Study",
    palette: ["#0f172a", "#0369a1", "#38bdf8", "#f0f9ff"],
    sunX: 640,
    sunY: 220,
  },
  {
    comp: 564,
    remoteUrl: "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/cropper-10_k24zxk.jpg",
    width: 1200,
    height: 900,
    title: "Terracotta Coast",
    palette: ["#4c0519", "#be123c", "#fda4af", "#fff1f2"],
    sunX: 780,
    sunY: 250,
  },
];

function buildSampleImage(spec: CropperSampleSpec): string {
  const { width, height, title, palette: [deep, mid, accent, glow], sunX, sunY } = spec;
  const horizon = Math.round(height * 0.62);
  const peakA = Math.round(width * 0.28);
  const peakB = Math.round(width * 0.68);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${deep}"/>
        <stop offset="65%" stop-color="${mid}"/>
        <stop offset="100%" stop-color="${accent}"/>
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#sky)"/>
    <circle cx="${sunX}" cy="${sunY}" r="${Math.round(height * 0.13)}" fill="${glow}" opacity="0.92"/>
    <path d="M0 ${horizon} L${peakA} ${Math.round(height * 0.34)} L${Math.round(width * 0.56)} ${horizon + 40} L${peakB} ${Math.round(height * 0.42)} L${width} ${horizon} L${width} ${height} L0 ${height} Z" fill="${deep}" opacity="0.72"/>
    <path d="M0 ${Math.round(height * 0.78)} Q${Math.round(width * 0.35)} ${Math.round(height * 0.66)} ${Math.round(width * 0.7)} ${Math.round(height * 0.79)} T${width} ${Math.round(height * 0.74)} L${width} ${height} L0 ${height} Z" fill="${mid}" opacity="0.88"/>
    <rect x="${Math.round(width * 0.08)}" y="${Math.round(height * 0.08)}" width="${Math.round(width * 0.84)}" height="${Math.round(height * 0.84)}" fill="none" stroke="${glow}" stroke-opacity="0.22" stroke-width="2"/>
    <text x="${Math.round(width * 0.06)}" y="${height - Math.round(height * 0.07)}" fill="${glow}" font-family="system-ui, sans-serif" font-size="${Math.round(height * 0.045)}" font-weight="600">${title}</text>
  </svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const sampleByVirtualPath = new Map<string, { readonly remoteUrl: string; readonly localDataUrl: string }>(
  cropperSamples.map((spec) => [
    `/vault/originui/comp-${spec.comp}/comp-${spec.comp}.tsx`,
    { remoteUrl: spec.remoteUrl, localDataUrl: buildSampleImage(spec) },
  ]),
);

const standaloneSampleImage = buildSampleImage(cropperSamples[0]!);

/** Replace only complete string/template literals matching the reviewed Origin UI cropper URLs. */
export function adaptOriginCropperAssets(virtualPath: string, content: string): string {
  const mapping = sampleByVirtualPath.get(virtualPath);
  if (!mapping) return content;
  const sourceFile = ts.createSourceFile(virtualPath, content, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const ranges: Array<readonly [number, number]> = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      node.text === mapping.remoteUrl
    ) {
      ranges.push([node.getStart(sourceFile), node.getEnd()]);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (ranges.length === 0) return content;
  const replacement = JSON.stringify(mapping.localDataUrl);
  let output = content;
  for (let i = ranges.length - 1; i >= 0; i--) {
    const [start, end] = ranges[i]!;
    output = output.slice(0, start) + replacement + output.slice(end);
  }
  return output;
}

/** Standalone primitive + block-width stage hosts for the reviewed Origin UI cropper demos. */
export const originCropperFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "originui/cropper": {
    exportName: "Cropper",
    props: {
      className: "h-80",
      image: standaloneSampleImage,
    },
    render: `typeof TargetMod.default === "function"
      ? <TargetMod.default />
      : (TargetMod.CropperDescription && TargetMod.CropperImage && TargetMod.CropperCropArea
        ? <div className="w-full max-w-lg">
            <Component {...props}>
              <TargetMod.CropperDescription />
              <TargetMod.CropperImage />
              <TargetMod.CropperCropArea />
            </Component>
          </div>
        : <div className="w-full max-w-lg"><Component {...props} /></div>)`,
  },
  ...Object.fromEntries(
    cropperSamples.map((spec) => [
      `originui/comp-${spec.comp}`,
      {
        runInDemo: true,
        // Origin UI cropper demos render inside a block-width card cell; under
        // Studio's flex-centered stage, md:flex-1 / w-full croppers collapse to
        // caption width without a block-level host container.
        render: `<div className="w-full max-w-lg"><Component /></div>`,
      } satisfies ReactPreviewFixture,
    ]),
  ),
};
