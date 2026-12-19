# 19 · Agent 工作台质量修复

## 已复现的问题

真实 Kimi 生成样例 `data/export-samples/agent-workbench-replay-20261126-1ecf07` 通过编译及导出，但浏览器验收失败：

- 浅色页面继承深色母组件令牌，部分文字与背景对比度仅约 1.1:1。
- G-MOTHER 自动清理移除了移动面板的 transform 和消息容器 overflow-y，破坏了面板关闭与滚动。
- 模型生成的单类隐藏规则先于基础 display:flex 规则，导致空态、历史搜索及停止按钮状态错误。

旧样例保留不动，不能作为修复后效果截图。

## 修改边界

### 请求级主题

`resolveRequestTheme()` 只处理当前请求。明确的明暗主题或有效品牌色请求生成有效 tokens，供 PLAN、SYNTH、预览和导出使用；相同 cssVar 的 domains 与 cssRootVariables 同步。原存储对象不修改，母组件自带的局部主题不重写。

兼容无主题覆盖的调用：namespace tokens 内容保持不变；无 tokens 且无明确主题时仍为 null，兼容读取工具仍返回空对象。不可信品牌色目前仅接受 #RGB / #RRGGBB，其他值不会插入运行时 CSS。

### 功能性 CSS

已证明属于页面的自有容器可使用明确的 overflow:auto/scroll、overflow-x/overflow-y:auto/scroll。该例外不适用于母组件根、内部元素、全局 html/body、未知选择器、hidden/clip、动态值或 !important。

自动清理不得删除显隐、位移、滚动、定位等功能性声明，包括通过删除整个选择器或不支持的 at-rule 间接删除。遇到这类情况仍返回原 G-MOTHER 诊断，不生成“清理后编译成功”的假合格页面。仍可清理不影响功能的违规颜色等声明，且必须继续通过所有门禁。

### 生成状态规范

合成提示明确要求：
- 使用组件限定的隐藏状态规则，放在基础和响应式规则之后。
- 移动面板以 display 状态开合，不依靠对含母组件祖先的 transform/opacity/visibility。
- 图标按钮保留 aria-label；历史切换更新对应内容；有明确的本地错误/重试演示；空态、运行、停止和完成状态一致。

这些提示词测试只证明指导已传入，不证明模型一定遵循。仍需真实浏览器验收。

## 验证

- `request-theme.test.ts`：请求隔离、domain/root 同步、无覆盖兼容、null、注入防护及两种合成模式的预览/导出令牌。
- `page-interaction-quality.test.ts`：自有滚动、越界拒绝、功能性 CSS 不得自动删除、合成提交拒绝而不交付、状态规范输入。
- 原来的删除 `.flex { display:block }` 后交付测试拆分为“装饰性规则可清理”与“原功能性规则必须拒绝”，保留旧场景本身作为回归。
- 全仓 build、typecheck、55 个测试文件 / 554 项通过。
- 修复后的真实生成与浏览器验收结果另存新样例目录，不以单元测试替代视觉质量结论。

公开请求/响应字段不变；没有修改正式注册库、原始资产、鉴权、CSP 或源码防泄漏边界。
