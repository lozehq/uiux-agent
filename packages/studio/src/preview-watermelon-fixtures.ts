import type { ReactPreviewFixture } from "./preview-fixtures.js";
import { nativeSidebarFixture } from "./preview-radix-fixtures.js";
import { watermelonCollectionFixtures } from "./preview-watermelon-collection-fixtures.js";

// Explicitly bind the original layout and business view. The registry also
// publishes demo.tsx, which must never become the preview entry or a dependency.
const dashboardViews = {
  "business-management": ["timelineView.tsx", "TimelineView"],
  "business-operations-dashboard": ["invoicesPageView.tsx", "default"],
  "e-commerce-dashboard": ["dashboardView.tsx", "DashboardView"],
  "incident-management": ["activeStreamViews.tsx", "ActiveStreamViews"],
  "invoice-generator-dashboard": ["invoicePageView.tsx", "InvoiceView"],
  "invoice-manager-dashboard": ["invoiceManagerView.tsx", "InvoiceManagerView"],
  "issue-tracking": ["queue-view.tsx", "default"],
  "lead-dashboard": ["kanbanBoardView.tsx", "KanbanBoardView"],
  "mail-dashboard": ["inboxView.tsx", "default"],
  "payment-operations-dashboard": ["dashboardView.tsx", "default"],
  "project-management-dashboard": ["settingsView.tsx", "SettingsView"],
  "task-management-dashboard": ["tasksPageView.tsx", "default"],
  "workflow-management-dashboard": ["dashboardView.tsx", "default"],
} as const;

// Only reviewed import sites may select a compatible dependency from another registry.
export function watermelonPreviewPrimitive(
  importer: string,
  specifier: string,
): { sourceId: "shadcn" | "originui"; specifier: string } | undefined {
  const root = "/vault/watermelon/invoice-manager-dashboard/";
  if (importer === root + "invoiceManagerView.tsx" && specifier === "@/components/ui/pagination") {
    return { sourceId: "shadcn", specifier: "@/registry/new-york-v4/ui/pagination" };
  }
  if (importer === root + "site-header.tsx" && specifier === "@/components/ui/popover") {
    return { sourceId: "shadcn", specifier: "@/registry/new-york-v4/ui/popover" };
  }
  // The table expects numeric pages and separate ellipsis flags, not Hexta's items.
  if (importer === "/vault/watermelon/data-table-11/data-table-11.tsx" &&
      specifier === "@/hooks/use-pagination") {
    return { sourceId: "originui", specifier: "@/registry/default/hooks/use-pagination" };
  }
  return undefined;
}

const routerImport = `import { MemoryRouter } from "react-router-dom";`;

function dashboardFixture(slug: keyof typeof dashboardViews): ReactPreviewFixture {
  const [view, name] = dashboardViews[slug];
  const root = `/vault/watermelon/${slug}`;
  const binding = name === "default" ? "BusinessView" : `{ ${name} as BusinessView }`;
  let setup = `import ${binding} from "${root}/${view}";`;
  let render = `<Component {...props}><BusinessView /></Component>`;

  if (slug === "business-management" || slug === "incident-management") {
    const location = slug === "business-management" ? "/dashboard/timeline" : "/active-streams";
    const currentView = slug === "business-management" ? "Timeline" : "Activity Stream";
    setup += `\n${routerImport}`;
    render = `<MemoryRouter initialEntries={["${location}"]}>
      <Component {...props} currentView="${currentView}">
        <BusinessView />
      </Component>
    </MemoryRouter>`;
  }

  if (slug === "mail-dashboard") {
    setup += `\nimport InboxLayout from "${root}/inboxLayout.tsx";`;
    render = `<Component {...props}>
      <InboxLayout><BusinessView /></InboxLayout>
    </Component>`;
  }

  if (slug === "invoice-generator-dashboard") {
    setup += `
      function InvoicePreview({ Layout }) {
        const [hidden, setHidden] = React.useState(false);
        const [view, setView] = React.useState("Invoice");
        return <Layout currentView={view} onNavigate={setView}
          isPreviewHidden={hidden} onTogglePreview={() => setHidden(value => !value)}>
          <BusinessView isPreviewHidden={hidden} />
        </Layout>;
      }`;
    render = `<InvoicePreview Layout={Component} />`;
  }

  if (slug === "e-commerce-dashboard") {
    setup += `
      function StorePreview({ Layout }) {
        const [view, setView] = React.useState("Dashboard");
        return <Layout currentView={view} onNavigate={setView}>
          <BusinessView />
        </Layout>;
      }`;
    render = `<StorePreview Layout={Component} />`;
  }

  return {
    entryFile: slug === "workflow-management-dashboard" ? "dashboard-layout.tsx" : "dashboardLayout.tsx",
    exportName: "DashboardLayout",
    setup,
    render,
  };
}

const capitalio: ReactPreviewFixture = {
  entryFile: "dashboard-layout.tsx",
  exportName: "default",
  setup: `
    import { DashboardNavigationProvider, useDashboardNavigation }
      from "/vault/watermelon/capitalio-dashboard/navigation.tsx";
    import { DashboardPage } from "/vault/watermelon/capitalio-dashboard/dashboard-page.tsx";
    import { AnalyticsPage } from "/vault/watermelon/capitalio-dashboard/analytics-page.tsx";
    function CapitalioView() {
      const { pathname } = useDashboardNavigation();
      return pathname === "/analytics" ? <AnalyticsPage /> : <DashboardPage />;
    }
  `,
  render: `<DashboardNavigationProvider>
    <Component {...props}><CapitalioView /></Component>
  </DashboardNavigationProvider>`,
};

const dashboardFixtures: Record<string, ReactPreviewFixture> = {
  "watermelon/capitalio-dashboard": capitalio,
};
for (const slug of Object.keys(dashboardViews) as (keyof typeof dashboardViews)[]) {
  dashboardFixtures[`watermelon/${slug}`] = dashboardFixture(slug);
}

export function needsWatermelonScrollStage(id: string): boolean {
  return Object.hasOwn(dashboardFixtures, id) || id === "watermelon/sidebar" ||
    (Object.hasOwn(watermelonCollectionFixtures, id) && id !== "watermelon/avatar-group");
}

export const watermelonPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  ...dashboardFixtures,
  ...watermelonCollectionFixtures,
  "watermelon/sidebar": {
    ...nativeSidebarFixture,
    entryFile: "sidebar.tsx",
  },
  "watermelon/availability": {
    entryFile: "availability.tsx",
    exportName: "Availability",
    props: {
      value: [
        { id: "slot-1", week_day: 1, start_time: "09:00", end_time: "12:00", active: true },
        { id: "slot-2", week_day: 3, start_time: "13:00", end_time: "16:30", active: true },
        { id: "slot-3", week_day: 5, start_time: "10:00", end_time: "14:00", active: true },
      ],
    },
  },
  "watermelon/timeline": {
    entryFile: "timeline.tsx",
    exportName: "Timeline",
    props: {
      rows: [
        { id: "design", label: "Design" },
        { id: "eng", label: "Engineering" },
      ],
      slots: [
        { id: "t1", rowId: "design", startTime: "09:30", duration: 90, title: "Critique" },
        { id: "t2", rowId: "eng", startTime: "11:00", duration: 120, title: "Release QA" },
      ],
    },
    render: `<div className="w-full max-w-3xl">
      <TargetMod.TimelineProvider config={{ startHour: 9, endHour: 17 }}>
        <Component {...props}>
          <TargetMod.TimelineHeader />
          <TargetMod.TimelineGrid>
            {props.rows.map((row) => (
              <TargetMod.TimelineRow key={row.id} row={row} slots={props.slots}>
                {(slot) => (
                  <TargetMod.TimelineSlot key={slot.id} slot={slot}>
                    <TargetMod.TimelineSlotContent>{slot.title}</TargetMod.TimelineSlotContent>
                  </TargetMod.TimelineSlot>
                )}
              </TargetMod.TimelineRow>
            ))}
          </TargetMod.TimelineGrid>
        </Component>
      </TargetMod.TimelineProvider>
    </div>`,
  },
  "watermelon/badge-03": {
    entryFile: "badge-03.tsx",
    exportName: "default",
    setup: routerImport,
    render: `<MemoryRouter><Component {...props} /></MemoryRouter>`,
  },
  "watermelon/theme-toggler": {
    entryFile: "theme-toggler.tsx",
    exportName: "ToggleGroup",
    props: { type: "single", defaultValue: "light", variant: "outline", "aria-label": "Preview theme" },
    setup: `
      function ThemePreview({ Component, props }) {
        const [theme, setTheme] = React.useState(props.defaultValue);
        return <div className={theme === "dark" ? "dark" : ""}>
          <div className="rounded-xl bg-background p-4 text-foreground">
            <Component {...props} defaultValue={undefined} value={theme}
              onValueChange={value => { if (value) setTheme(value); }}>
              <TargetMod.ToggleGroupItem value="light">Light</TargetMod.ToggleGroupItem>
              <TargetMod.ToggleGroupItem value="dark">Dark</TargetMod.ToggleGroupItem>
            </Component>
          </div>
        </div>;
      }
    `,
    render: `<ThemePreview Component={Component} props={props} />`,
  },
};
