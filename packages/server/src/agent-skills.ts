import type { BootstrapResponse, PublicSkill, PublicSkillStep } from "@uiux-agent/schema";
import { buildOpenApiDocument } from "./openapi.js";

type Operation = {
  operationId: string;
  requestBody?: { content: Record<string, { schema: { $ref: string }; example: Record<string, unknown> }> };
  responses: Record<string, { content?: Record<string, { schema: unknown }> }>;
};
const schemaRefs = (value: unknown): string[] => {
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  return typeof record.$ref === "string" ? [`/openapi.json${record.$ref}`] : Object.values(record).flatMap(schemaRefs);
};
const newOperationKey = "每个逻辑生成/修改操作由调用方创建唯一 operationKey；重试同一操作时保留它，修改内容时换新值。";

/** Task-oriented instructions derived from the public contract, with no model or registry access. */
export function buildAgentGuidance(
  namespace: string,
  permissions: BootstrapResponse["permissions"],
  composerMode: BootstrapResponse["composerMode"],
  requestsPerMinute: number,
): Pick<BootstrapResponse, "skills" | "quickstart" | "readiness"> {
  const document = buildOpenApiDocument(namespace);
  const operations = new Map<string, { path: string; method: "GET" | "POST"; contract: Operation }>();
  for (const [path, methods] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      const contract = operation as Operation;
      operations.set(contract.operationId, { path, method: method.toUpperCase() as "GET" | "POST", contract });
    }
  }
  function step(id: string, operationId: string, guidance: string, options: Partial<PublicSkillStep> = {}): PublicSkillStep {
    const operation = operations.get(operationId);
    if (!operation) throw new Error(`Public skill references an unknown operation: ${operationId}`);
    const input = operation.contract.requestBody?.content["application/json"];
    const successResponses = Object.entries(operation.contract.responses).filter(([code]) => /^2\d\d$/.test(code));
    const media = successResponses.flatMap(([, response]) => Object.keys(response.content ?? {}));
    return {
      id, operationId, method: operation.method, path: operation.path,
      authentication: "tenant-key",
      responseFormat: media.includes("text/html") ? "html" : media.includes("text/event-stream") ? "sse" : "json",
      ...(input ? { inputSchemaRef: `/openapi.json${input.schema.$ref}` } : {}),
      outputSchemaRefs: [...new Set(successResponses.flatMap(([, response]) => schemaRefs(response)))],
      request: { headers: input ? { "Content-Type": "application/json" } : {}, ...(input ? { body: structuredClone(input.example) } : {}) },
      bindings: { path: {}, headers: {}, body: {} }, resultBindings: {},
      successStatuses: successResponses.map(([status]) => Number(status)), guidance, ...options,
    };
  }
  const create = () => step("create", "createSession", "先创建会话，保存返回的 sessionId。示例已使用当前 Key 的默认命名空间。", {
    resultBindings: { sessionId: "/sessionId", baseRevision: "/revision" },
  });
  const generate = (exporting = false) => step("generate", "generateSession", "把示例 prompt 换成用户需求；非空 componentIds 与 hostStack 同传时要求全部原生编译，否则 ERR_SYNTH_NATIVE_REQUIRED，不静默改写。202 只表示任务已接受。", {
    request: { headers: { "Content-Type": "application/json", Prefer: "respond-async" },
      body: { prompt: "设计一个清晰易用的 AI Agent 工作台，包含任务历史、消息输入和执行反馈",
        customizations: { copyLanguage: "zh-CN", tone: "清爽浅色工作台" },
        deliveryMode: exporting ? "specialized-export" : "hosted-bundle",
        ...(exporting && permissions.hostSourceExport ? { hostStack: { dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", tailwindcss: "^4.0.0" } } } : {}) } },
    bindings: { path: { sessionId: "sessionId" }, headers: { "Idempotency-Key": "operationKey" }, body: {} },
    resultBindings: { jobId: "/jobId" }, successStatuses: [202],
  });
  const status = () => step("status", "getJob", "按 quickstart.pollIntervalMs 轮询；只有 succeeded 才取结果，failed 时读取 error 并停止盲目重试。", {
    bindings: { path: { jobId: "jobId" }, headers: {}, body: {} },
    completion: { pointer: "/status", successValues: ["succeeded"], failureValues: ["failed"] },
    resultBindings: { sessionId: "/sessionId", baseRevision: "/result/revision", nodeId: "/result/uiIr/nodes/0/nodeId",
      previewUrl: "/result/generation/previewUrl", specializedExport: "/result/generation/specializedExport" },
  });
  const preview = () => step("preview", "getPreview", "打开刚返回的完整 previewUrl，不修改 ticket；预览不需要附带 API Key。检查页面和交互后再交付。", {
    authentication: "signed-url", bindings: { path: {}, headers: {}, body: {}, url: "previewUrl" },
  });
  const skills: PublicSkill[] = [
    {
      id: "discover_components", title: "查找组件与设计能力", authorized: true,
      whenToUse: "需要寻找可复用组件、了解设计令牌，或在生成前选择组件时。",
      prerequisites: ["搜索必须表达具体需求，不能请求全量枚举或母组件源码。"],
      inputs: [{ name: "query", required: true, description: "描述组件用途、交互或视觉意图。" }],
      steps: [
        step("search", "searchCapabilities", "将 query 换成具体需求，保存 cards[].contract.id。未显式选型时可跳过检索，让平台自动选择。"),
        step("tokens", "getDesignTokens", "可选：了解当前命名空间设计令牌。", { request: { headers: {}, query: { namespace } } }),
        step("analyze", "analyzeHostContext", "可选：从宿主 package.json 提取依赖名称和版本；同一摘要作为生成时的 hostStack，不上传源码。"),
      ],
      nextAction: "使用 generate_ui；把选中的公开组件 ID 放入 componentIds。",
    },
    {
      id: "generate_ui", title: "生成组件或 UI 页面", authorized: true,
      whenToUse: "用户明确要求创建一个新界面、页面或组件预览时。",
      prerequisites: [newOperationKey, "调用生成会使用服务端模型资源；读取技能说明本身不会生成页面。"],
      inputs: [
        { name: "prompt", required: true, description: "界面用途、布局、风格及需要实现的交互。替换示例请求中的 prompt。" },
        { name: "componentIds", required: false, description: "检索返回的组件 ID；省略时由平台选型。非空列表与 hostStack 同传时强制原生。" },
        { name: "hostStack", required: false, description: "宿主依赖摘要，用于原生挂载和按栈交付。" },
        { name: "customizations", required: false, description: "语言、品牌色、布局、动效和交互偏好。" },
      ],
      steps: [create(), generate(), status(), preview()],
      nextAction: "先检查 rendering 的节点模式、选型来源和降级原因，再打开预览验收。compiled 不代表浏览器已验证；继续修改用 edit_ui，需要授权源码用 export_ui。",
    },
    {
      id: "edit_ui", title: "修改已有界面", authorized: true,
      whenToUse: "已有 sessionId，需要修改特定节点的标题、摘要、样式或交互要求时。",
      prerequisites: ["保留现有 sessionId；先读最新版本并根据用户意图选择节点，不能猜 nodeId。", newOperationKey],
      inputs: [
        { name: "sessionId", required: true, description: "先前创建并生成的会话 ID。" },
        { name: "changes", required: true, description: "至少一个 title、summary、variant 或 instructions 字段。" },
      ],
      steps: [
        step("read-session", "getSession", "获取最新 revision 和 uiIr.nodes。绑定示例取第一个节点，实际应选择用户要修改的节点。", {
          bindings: { path: { sessionId: "sessionId" }, headers: {}, body: {} },
          resultBindings: { baseRevision: "/revision", nodeId: "/uiIr/nodes/0/nodeId" },
        }),
        step("patch", "patchSession", "使用刚读取的 nodeId/baseRevision 和新 operationKey。示例同步返回结果；长修改可加 Prefer: respond-async 并按 inspect_result 查询。", {
          request: { headers: { "Content-Type": "application/json" },
            body: { nodeId: "node-id-from-session", baseRevision: 1, changes: { title: "更新后的任务摘要" } } },
          bindings: { path: { sessionId: "sessionId" }, headers: { "Idempotency-Key": "operationKey" }, body: { "/nodeId": "nodeId", "/baseRevision": "baseRevision" } },
          resultBindings: { baseRevision: "/revision", previewUrl: "/generation/previewUrl" }, successStatuses: [201],
        }),
      ],
      nextAction: "打开新的 previewUrl 验收。409 先区分版本冲突与幂等冲突，不直接覆盖其他修改。",
    },
    {
      id: "inspect_result", title: "查看任务进度与预览", authorized: true,
      whenToUse: "已收到 jobId 时查询任务；如果已经有 previewUrl，可直接执行 preview 步骤，不必再查询任务。",
      prerequisites: ["jobId 和 previewUrl 至少有一个。使用同一 Key 访问自己租户的任务；任务可能因进程重启或过期而不存在。"],
      inputs: [
        { name: "jobId", required: false, description: "等待任务时使用生成返回的 jobId。" },
        { name: "previewUrl", required: false, description: "已有结果时直接使用完整签名 URL，不构造票据。" },
      ],
      steps: [status(), preview()],
      nextAction: "HTTP 200 不是任务成功；以 completion 定义的终态判断。需要事件流可按 OpenAPI 的 streamJobEvents 调用。",
    },
    {
      id: "export_ui", title: "获取可集成的源码", authorized: permissions.deliveryModes.includes("specialized-export"),
      whenToUse: "用户需要把生成结果集成进本地工程，而不只是查看托管预览时。",
      ...(!permissions.deliveryModes.includes("specialized-export") ? {
        authorizationReason: "当前 Key 未获源码导出权限。可先使用 generate_ui 生成托管预览；导出需由平台运营方授权。",
      } : {}),
      prerequisites: ["导出受租户权限和许可证双重限制。母组件源码还需要 hostSourceExport；不会因为技能存在就自动获得权限。", newOperationKey],
      inputs: [
        { name: "prompt", required: true, description: "描述需要交付的界面。" },
        { name: "hostStack", required: false, description: "需要宿主多文件包时提供宿主摘要，并确认 hostSourceExport 已授权。" },
      ],
      steps: permissions.deliveryModes.includes("specialized-export") ? [create(), generate(true), status()] : [],
      nextAction: "从 specializedExport 读取 code/css 或 files/manifest。校验路径与哈希，按依赖说明接入并测试，不覆盖已有未提交文件。",
    },
  ];
  return {
    skills,
    quickstart: {
      skillId: "generate_ui", stepIds: ["create", "generate", "status", "preview"],
      pollIntervalMs: Math.max(2000, Math.ceil(120_000 / requestsPerMinute)),
      instructions: [
        "选择对应技能后再执行，不能因读取 bootstrap 就自动发起生成。首次使用按 generate_ui 的 stepIds 顺序。",
        "request 是可替换业务内容的示例；method/path/schemaRef 从 OpenAPI 派生。把用户需求写进 prompt。",
        "先生成唯一 operationKey。resultBindings 的值是响应 JSON Pointer；存在时保存到同名变量。bindings 将变量填入路径参数、请求头或请求体 JSON Pointer，保留数字等原类型。",
        "bindings.url 表示使用已返回的完整 URL，而不是自行拼 ticket。只向配置的同源 API 发送租户 Key；不要跟随带凭据的跨源重定向。",
        "请求已接受、任务成功和视觉验收是三个不同阶段。按 completion 等待终态，失败遵循 conventions.errors。",
      ],
    },
    readiness: {
      api: "reachable", generation: composerMode === "deterministic" ? "demo_only" : "not_checked",
      explanation: composerMode === "deterministic"
        ? "当前为确定性演示模式，不代表真实模型设计。"
        : "当前配置模型模式，但本说明不会调用模型或探测供应商。技能授权不代表上游模型可用，也不代表页面质量已验收。",
    },
  };
}
