import type { ReactPreviewFixture } from "./preview-fixtures.js";

const flowSetup = `
  import { ReactFlow as PreviewFlow, ReactFlowProvider as PreviewFlowProvider, Background as PreviewBg, Handle as PreviewHandle, Position as PreviewPosition } from "@xyflow/react";
  const previewFlowNodes = [
    { id: "start", position: { x: 40, y: 90 }, data: { label: "Prompt Input" }, sourcePosition: PreviewPosition.Right, targetPosition: PreviewPosition.Left },
    { id: "agent", position: { x: 280, y: 90 }, data: { label: "Synthesizer" }, sourcePosition: PreviewPosition.Right, targetPosition: PreviewPosition.Left },
  ];
  const previewFlowEdges = [
    { id: "e-start-agent", source: "start", target: "agent", animated: true },
  ];
`;

/** Native ReactFlow / ReactFlowProvider preview hosts for the 6 reviewed ai-elements flow primitives. */
export const xyflowPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "ai-elements/canvas": {
    exportName: "Canvas",
    props: {},
    setup: flowSetup,
    render: `typeof TargetMod.default === "function"
      ? <TargetMod.default />
      : <div className="h-[380px] w-full max-w-2xl overflow-hidden rounded-xl border bg-card">
          <Component nodes={previewFlowNodes} edges={previewFlowEdges} />
        </div>`,
  },
  "ai-elements/controls": {
    exportName: "Controls",
    props: {},
    setup: flowSetup,
    render: `typeof TargetMod.default === "function"
      ? <TargetMod.default />
      : <div className="h-[380px] w-full max-w-2xl overflow-hidden rounded-xl border bg-card">
          <PreviewFlowProvider>
            <PreviewFlow nodes={previewFlowNodes} edges={previewFlowEdges} fitView>
              <PreviewBg />
              <Component />
            </PreviewFlow>
          </PreviewFlowProvider>
        </div>`,
  },
  "ai-elements/panel": {
    exportName: "Panel",
    props: { position: "top-right" },
    setup: flowSetup,
    render: `typeof TargetMod.default === "function"
      ? <TargetMod.default />
      : <div className="h-[380px] w-full max-w-2xl overflow-hidden rounded-xl border bg-card">
          <PreviewFlowProvider>
            <PreviewFlow nodes={previewFlowNodes} edges={previewFlowEdges} fitView>
              <PreviewBg />
              <Component {...props}>
                <div className="px-2 py-1 text-xs font-medium">Workflow Canvas · 2 nodes</div>
              </Component>
            </PreviewFlow>
          </PreviewFlowProvider>
        </div>`,
  },
  "ai-elements/node": {
    exportName: "Node",
    props: { handles: { target: true, source: true } },
    setup: `
      ${flowSetup}
      function PreviewNodeCard() {
        const CardNode = TargetMod.Node;
        const Header = TargetMod.NodeHeader;
        const Title = TargetMod.NodeTitle;
        const Desc = TargetMod.NodeDescription;
        const Content = TargetMod.NodeContent;
        const Footer = TargetMod.NodeFooter;
        return (
          <CardNode handles={{ target: true, source: true }} className="w-64">
            {Header && <Header>{Title && <Title>Classifier</Title>}{Desc && <Desc>Routes intents</Desc>}</Header>}
            {Content && <Content><p className="text-xs text-muted-foreground">Confidence threshold: 0.85</p></Content>}
            {Footer && <Footer><span className="text-xs text-muted-foreground">Active</span></Footer>}
          </CardNode>
        );
      }
      const nodeTypes = { aiNode: PreviewNodeCard };
      const customNodes = [{ id: "n1", type: "aiNode", position: { x: 140, y: 60 }, data: {} }];
    `,
    render: `typeof TargetMod.default === "function"
      ? <TargetMod.default />
      : <div className="h-[380px] w-full max-w-2xl overflow-hidden rounded-xl border bg-card">
          <PreviewFlowProvider>
            <PreviewFlow nodes={customNodes} nodeTypes={nodeTypes} fitView>
              <PreviewBg />
            </PreviewFlow>
          </PreviewFlowProvider>
        </div>`,
  },
  "ai-elements/toolbar": {
    exportName: "Toolbar",
    props: { isVisible: true },
    setup: `
      ${flowSetup}
      function PreviewToolbarNode() {
        const ToolbarComp = TargetMod.Toolbar;
        return (
          <div className="rounded-lg border bg-card px-4 py-3 text-sm font-medium shadow-xs">
            <PreviewHandle type="target" position={PreviewPosition.Left} />
            Selected Node
            <PreviewHandle type="source" position={PreviewPosition.Right} />
            <ToolbarComp isVisible>
              <button type="button" className="rounded px-2 py-1 text-xs hover:bg-secondary">Run</button>
              <button type="button" className="rounded px-2 py-1 text-xs hover:bg-secondary">Duplicate</button>
            </ToolbarComp>
          </div>
        );
      }
      const toolbarNodeTypes = { withToolbar: PreviewToolbarNode };
      const toolbarNodes = [{ id: "t1", type: "withToolbar", position: { x: 180, y: 120 }, data: {}, selected: true }];
    `,
    render: `typeof TargetMod.default === "function"
      ? <TargetMod.default />
      : <div className="h-[380px] w-full max-w-2xl overflow-hidden rounded-xl border bg-card">
          <PreviewFlowProvider>
            <PreviewFlow nodes={toolbarNodes} nodeTypes={toolbarNodeTypes} fitView>
              <PreviewBg />
            </PreviewFlow>
          </PreviewFlowProvider>
        </div>`,
  },
  "ai-elements/edge": {
    props: {},
    setup: `
      ${flowSetup}
      const edgeDemoNodes = [
        { id: "a", position: { x: 30, y: 60 }, data: { label: "Source" }, sourcePosition: PreviewPosition.Right, targetPosition: PreviewPosition.Left },
        { id: "b", position: { x: 300, y: 40 }, data: { label: "Animated" }, sourcePosition: PreviewPosition.Right, targetPosition: PreviewPosition.Left },
        { id: "c", position: { x: 300, y: 150 }, data: { label: "Temporary" }, sourcePosition: PreviewPosition.Right, targetPosition: PreviewPosition.Left },
      ];
      const edgeDemoEdges = [
        { id: "e-anim", source: "a", target: "b", type: "animated" },
        { id: "e-temp", source: "a", target: "c", type: "temporary" },
      ];
    `,
    render: `typeof TargetMod.default === "function"
      ? <TargetMod.default />
      : (TargetMod.Edge?.Animated && TargetMod.Edge?.Temporary
        ? <div className="h-[380px] w-full max-w-2xl overflow-hidden rounded-xl border bg-card">
            <PreviewFlowProvider>
              <PreviewFlow
                nodes={edgeDemoNodes}
                edges={edgeDemoEdges}
                edgeTypes={{ animated: TargetMod.Edge.Animated, temporary: TargetMod.Edge.Temporary }}
                fitView
              >
                <PreviewBg />
              </PreviewFlow>
            </PreviewFlowProvider>
          </div>
        : null)`,
  },
};
