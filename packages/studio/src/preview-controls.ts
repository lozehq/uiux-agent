export interface PreviewPropField {
  name: string;
  label: string;
  type: "number" | "boolean" | "string" | "select" | "colors";
  defaultValue?: number | boolean | string;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  description?: string;
  palettes?: Array<{ label: string; colors: string[] }>;
}

export interface ComponentPreviewControls {
  componentName: string;
  fields: PreviewPropField[];
}

interface PreviewControlPreset extends ComponentPreviewControls {
  /** The component is an absolute background that needs a viewport-sized host. */
  fillStage?: boolean;
}

const presets = new Map<string, PreviewControlPreset>([
  ["23rd/shader-anime-fire", {
    componentName: "ShaderAnimeFire",
    fillStage: true,
    fields: [
      {
        name: "colors",
        label: "调色板",
        type: "colors",
        description: "从余烬到焰芯的三段颜色；未设置时跟随预览主题。",
        palettes: [
          { label: "火焰", colors: ["#D8341A", "#F9731E", "#FFBA3A"] },
          { label: "极光蓝", colors: ["#2443C6", "#367FFA", "#9DEBFA"] },
          { label: "霓虹绿", colors: ["#13774E", "#49CF5E", "#D8FF80"] },
          { label: "电光紫", colors: ["#7824A2", "#CF52DF", "#FFA8DD"] },
        ],
      },
      { name: "speed", label: "上升速度", type: "number", min: 0, max: 4, step: 0.05, defaultValue: 0.6 },
      { name: "intensity", label: "火焰强度", type: "number", min: 0, max: 1, step: 0.01, defaultValue: 1 },
      { name: "height", label: "火焰高度", type: "number", min: 0, max: 1, step: 0.01, defaultValue: 0.45 },
      { name: "interactive", label: "跟随指针", type: "boolean", defaultValue: true, description: "火焰会朝指针伸展。" },
      { name: "dither", label: "像素抖动", type: "boolean", defaultValue: false, description: "在平滑色块上叠加有序像素。" },
      { name: "pixelSize", label: "像素尺寸", type: "number", min: 1, max: 64, step: 1, defaultValue: 1, description: "开启像素抖动后生效。" },
    ],
  }],
]);

export function getPreviewControlPreset(id: string): PreviewControlPreset | undefined {
  return presets.get(id);
}
