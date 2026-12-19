import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { shadcnPreviewStyles } from "./preview-radix-fixtures.js";

// Use the registry's own ChartContainer, context, tooltip and responsive sizing.
// The preview supplies only the data and child chart expected by its contract.
const chartContainer: ReactPreviewFixture = {
  exportName: "ChartContainer",
  setup: `
    import { BarChart, Bar, CartesianGrid, XAxis } from "recharts";

    const previewChartData = [
      { month: "Jan", projects: 18 },
      { month: "Feb", projects: 32 },
      { month: "Mar", projects: 24 },
      { month: "Apr", projects: 41 },
      { month: "May", projects: 35 },
      { month: "Jun", projects: 48 },
    ];

    const previewChartConfig = {
      projects: {
        label: "Projects",
        color: "var(--chart-1, #6478e8)",
      },
    };
  `,
  render: `<Component
    config={previewChartConfig}
    className="w-full min-w-0 max-w-2xl"
    style={{ height: "min(300px, 76dvh)", width: "100%", minWidth: 0 }}
    aria-label="Monthly projects"
  >
    <BarChart data={previewChartData} margin={{ top: 12, right: 12, bottom: 4, left: 12 }}>
      <CartesianGrid vertical={false} strokeDasharray="3 3" />
      <XAxis
        dataKey="month"
        tickLine={false}
        axisLine={false}
        tickMargin={8}
        interval={0}
      />
      <TargetMod.ChartTooltip
        cursor={false}
        content={<TargetMod.ChartTooltipContent />}
      />
      <Bar
        dataKey="projects"
        fill="var(--color-projects)"
        radius={[5, 5, 0, 0]}
        maxBarSize={52}
      />
    </BarChart>
  </Component>`,
};

const chartSources = [
  "shadcn-default",
  "shadcn-new-york",
  "shadcn",
  ...["aria", "base", "radix"].flatMap(family =>
    shadcnPreviewStyles.map(style => `shadcn-${family}-${style}`),
  ),
  "hextaui",
  "obsidianui",
  "watermelon",
];

export const chartPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> =
  Object.fromEntries(chartSources.map(source => [`${source}/chart`, chartContainer]));
