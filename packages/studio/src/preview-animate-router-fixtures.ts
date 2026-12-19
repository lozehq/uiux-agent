import type { ReactPreviewFixture } from "./preview-fixtures.js";

const routePage = `
  function PreviewRoutePage({ pathname }) {
    const overview = pathname === "/overview";
    return <section data-preview-route={pathname} className="rounded-xl border bg-card p-4 text-card-foreground">
      <h2 className="text-lg font-semibold">{overview ? "Overview" : "Details"}</h2>
      <p className="mt-2 text-sm">{overview ? "Explore the original page transition." : "The route changed inside this preview."}</p>
    </section>;
  }
`;

const reactRouter: ReactPreviewFixture = {
  exportName: "PageTransition",
  props: {},
  dependencies: { "react-router": "8.5.4" },
  setup: `
    import { MemoryRouter, useLocation, useNavigate } from "react-router";
    ${routePage}
    function PreviewReactRouteLayout({ Component, props }) {
      const { pathname } = useLocation();
      const navigate = useNavigate();
      return <div className="w-full min-w-0" style={{ maxWidth: 560 }}>
        <nav aria-label="Preview routes" className="mb-3 flex gap-2">
          <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={pathname === "/overview"}
            onClick={() => navigate(-1)}>Back</button>
          <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={pathname === "/details"}
            onClick={() => navigate("/details")}>Details</button>
        </nav>
        <Component {...props}><PreviewRoutePage pathname={pathname} /></Component>
      </div>;
    }
    function PreviewRouterPreview({ Component, props }) {
      return <MemoryRouter initialEntries={["/overview"]} useTransitions>
        <PreviewReactRouteLayout Component={Component} props={props} />
      </MemoryRouter>;
    }
  `,
  render: `<PreviewRouterPreview Component={Component} props={props} />`,
};

const tanstackRouter: ReactPreviewFixture = {
  exportName: "PageTransition",
  props: {},
  dependencies: { "@tanstack/react-router": "1.171.0" },
  setup: `
    import { createMemoryHistory, createRootRoute, createRoute, createRouter,
      RouterProvider, Outlet, useRouter, useRouterState } from "@tanstack/react-router";
    ${routePage}
    const PreviewRouteInputs = React.createContext(null);
    function PreviewTanstackRouteLayout() {
      const { Component, props } = React.useContext(PreviewRouteInputs);
      const router = useRouter();
      const pathname = useRouterState({ select: state => state.location.pathname });
      return <div className="w-full min-w-0" style={{ maxWidth: 560 }}>
        <nav aria-label="Preview routes" className="mb-3 flex gap-2">
          <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={pathname === "/overview"}
            onClick={() => router.history.back()}>Back</button>
          <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={pathname === "/details"}
            onClick={() => router.navigate({ to: "/details", resetScroll: false })}>Details</button>
        </nav>
        <Component {...props}><Outlet /></Component>
      </div>;
    }
    function PreviewRouterPreview({ Component, props }) {
      const [router] = React.useState(() => {
        const root = createRootRoute({ component: PreviewTanstackRouteLayout });
        const overview = createRoute({ getParentRoute: () => root, path: "/overview",
          component: () => <PreviewRoutePage pathname="/overview" /> });
        const details = createRoute({ getParentRoute: () => root, path: "/details",
          component: () => <PreviewRoutePage pathname="/details" /> });
        return createRouter({ routeTree: root.addChildren([overview, details]),
          history: createMemoryHistory({ initialEntries: ["/overview"] }), defaultViewTransition: true });
      });
      return <PreviewRouteInputs.Provider value={{ Component, props }}>
        <RouterProvider router={router} />
      </PreviewRouteInputs.Provider>;
    }
  `,
  render: `<PreviewRouterPreview Component={Component} props={props} />`,
};

export const animateRouterFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "components-page-transition-react-router": reactRouter,
  "components-page-transition-tanstack-router": tanstackRouter,
};
