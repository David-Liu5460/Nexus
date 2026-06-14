# Helixent 方案设计

## 1. 背景与目标

Helixent 是一个基于 Bun 技术栈的轻量级 ReAct-style Agent Loop 库。核心命题：LLM 在一个循环中反复调用工具，直到它决定停下来（Reasoning + Acting）。

本方案要解决的设计问题：

- 把技术文档里的分层架构（Foundation / Agent / Coding / Community）落成清晰的模块边界与依赖方向。
- 统一两套 API 的定位：`demo.md` 里的低层 `new Agent({ prompt, tools, middlewares })`（Layer 2）与技术文档里的高层 `createCodingAgent({ model })`（Layer 3）。
- 定义贯穿全系统的核心类型（Model / Message / Tool / Middleware），保证上层模块只依赖抽象、不绑定具体 Provider。
- 给出可流式输出的 Agent Loop 执行模型，以及 Middleware 七个 Hook 的介入时机。

非目标（本期不展开）：Sub-agent、Agent Team、Sessioning、Print Mode、CLI 完整实现——这些列入 Roadmap，但接口预留。

## 2. 总体架构

四层 + 一个解耦的 community 适配区。依赖方向严格单向向下：上层依赖下层抽象，下层不感知上层。

```
┌─────────────────────────────────────────────────────────┐
│  Layer 3  coding/      Coding Agent（领域特化）            │
│           createCodingAgent() 预装工具 + Skills            │
├─────────────────────────────────────────────────────────┤
│  Layer 2  agent/       Agent Loop（通用 ReAct）            │
│           Agent 类 + Middleware + Skills Middleware        │
├─────────────────────────────────────────────────────────┤
│  Layer 1  foundation/  核心原语                            │
│           Model | Message | Tool                          │
└─────────────────────────────────────────────────────────┘
        ▲
        │ implements（运行时注入，编译期不依赖）
        │
┌───────┴─────────────────────────────────────────────────┐
│  community/openai   OpenAIModelProvider                  │
│  （实现 foundation 的 ModelProvider 接口）                 │
└──────────────────────────────────────────────────────────┘
```

依赖规则：

- `foundation` 不依赖任何其它层，是纯抽象与基础数据类型。
- `agent` 仅依赖 `foundation`，保持领域无关。
- `coding` 依赖 `agent` 和 `foundation`，注入编码工具集与默认 Prompt。
- `community/*` 依赖 `foundation`，实现其 Provider 接口；由调用方在运行时注入，核心库不反向依赖第三方 SDK。

这条规则决定了「定义一次 Model，切换 Provider 无需改 Agent 代码」能够成立。

## 3. 目录结构

```
src/
├── foundation/
│   ├── model/
│   │   ├── model.ts            # Model 类：统一的 LLM 抽象
│   │   ├── model-provider.ts   # ModelProvider 接口（community 实现它）
│   │   └── types.ts            # ModelConfig / ModelRequest / ModelStreamChunk
│   ├── message/
│   │   ├── message.ts          # Message 类型与构造助手
│   │   └── content.ts          # ContentPart 联合类型（text/thinking/tool_use/tool_result）
│   ├── tool/
│   │   ├── tool.ts             # Tool 定义与 defineTool() 工厂
│   │   └── types.ts            # ToolSchema / ToolContext / ToolResult
│   └── index.ts                # 桶文件，对外导出
├── agent/
│   ├── agent.ts                # Agent 类：Loop 编排核心
│   ├── agent-context.ts        # AgentContext：贯穿一次运行的可变状态
│   ├── agent-middleware.ts     # Middleware 接口与七个 Hook 定义
│   ├── loop.ts                 # think → act → observe 的单步与循环实现
│   ├── skills/
│   │   ├── skills-middleware.ts# 内置 Skills Middleware
│   │   └── skill.ts            # Skill 类型与 SKILL.md frontmatter 解析
│   └── index.ts
├── coding/
│   ├── create-coding-agent.ts  # createCodingAgent() 高层工厂
│   ├── prompt.ts               # 默认编码 Prompt（对应 demo.md 的 system prompt）
│   ├── tools/                  # read_file / write_file / str_replace / bash / ...
│   └── index.ts
├── community/
│   └── openai/
│       ├── openai-model-provider.ts
│       └── index.ts
├── cli/                        # Roadmap：交互式终端入口（本期占位）
└── index.ts                    # 顶层桶文件
skills/                         # 内置 Skills（已存在 coding-plan / deep-research-plan）
```

对外 import 路径（通过 package.json `exports` 子路径映射）：

- `helixent/foundation`
- `helixent/agent`
- `helixent/coding`
- `helixent/community/openai`

## 4. Layer 1 — Foundation 核心原语

### 4.1 Model 与 ModelProvider

`ModelProvider` 是 community 适配器要实现的唯一接口；`Model` 是对它的封装，持有模型名与运行参数。

```typescript
// foundation/model/types.ts
export interface ModelConfig {
  max_tokens?: number;
  temperature?: number;
  thinking?: { type: "enabled" | "disabled" };
}

export interface ModelRequest {
  model: string;
  messages: Message[];
  tools?: ToolSchema[];
  config?: ModelConfig;
  signal?: AbortSignal;
}

// 流式分片：Provider 把各家协议归一成这一种 chunk
export type ModelStreamChunk =
  | { type: "text_delta"; text: string }
  | { type: "thinking_delta"; thinking: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "message_stop"; stopReason: "end_turn" | "tool_use" | "max_tokens" };

// foundation/model/model-provider.ts
export interface ModelProvider {
  // 返回归一化后的流式分片；非流式由上层基于流自行聚合
  stream(req: ModelRequest): AsyncIterable<ModelStreamChunk>;
}

// foundation/model/model.ts
export class Model {
  constructor(
    public readonly name: string,
    private readonly provider: ModelProvider,
    public readonly config: ModelConfig = {},
  ) {}

  stream(input: Omit<ModelRequest, "model" | "config">): AsyncIterable<ModelStreamChunk> {
    return this.provider.stream({ ...input, model: this.name, config: this.config });
  }
}
```

设计要点：

- Provider 只需实现 `stream`。文档承诺「目前 OpenAI 兼容，将来支持 Anthropic」——两家协议差异（如 Anthropic 的 content block、OpenAI 的 delta）全部被收敛进各自 Provider 的归一化逻辑里，`ModelStreamChunk` 是契约边界。
- `Model` 不持有 apiKey/baseURL；这些属于 Provider 构造参数，关注点分离。

### 4.2 Message 与 ContentPart

整个系统只有一种对话记录类型，是会话上下文的唯一数据源。

```typescript
// foundation/message/content.ts
export type ContentPart =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; toolUseId: string; result: ToolResult };

// foundation/message/message.ts
export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content: ContentPart[];
}
```

- 一条 assistant 消息可同时包含 `thinking`、`text` 和多个 `tool_use`（对应并行工具调用）。
- 工具执行结果以 `role: "tool"` 的消息回填，`tool_result.toolUseId` 关联到对应的 `tool_use.id`。这正是 demo 流式渲染里 `content.type` 分支判断的来源。

### 4.3 Tool

```typescript
// foundation/tool/types.ts
export interface ToolSchema {
  name: string;
  description: string;
  parameters: Record<string, unknown>; // JSON Schema
}

export interface ToolContext {
  cwd: string;
  signal: AbortSignal;
  // 预留：sub-agent 生成、嵌套 Agent 句柄
}

export type ToolResult =
  | { ok: true; content: string }
  | { ok: false; error: string; code?: string };

// foundation/tool/tool.ts
export interface Tool<I = Record<string, unknown>> {
  schema: ToolSchema;
  execute(input: I, ctx: ToolContext): Promise<ToolResult>;
}

export function defineTool<I>(def: {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (input: I, ctx: ToolContext) => Promise<ToolResult>;
}): Tool<I>;
```

- `ToolResult` 用可辨识联合表达成功/失败，呼应 demo 的「Use tool result summaries and error codes to decide the next step」——失败带 `code`，让模型据此决定下一步而非直接崩溃。
- `defineTool` 是工厂助手，统一 schema 与 execute 的绑定。

## 5. Layer 2 — Agent Loop

### 5.1 Agent 类（低层 API，对应 demo.md）

这是 `demo.md` 里 `new Agent({ model, prompt, messages, tools, middlewares })` 的精确落点。

```typescript
// agent/agent.ts
export interface AgentOptions {
  model: Model;
  prompt: string;                 // system prompt
  messages?: Message[];           // 初始对话历史
  tools?: Tool[];
  middlewares?: Middleware[];
  cwd?: string;                   // 默认 process.cwd()
  maxSteps?: number;              // 防失控，默认如 50
}

export class Agent {
  constructor(options: AgentOptions);

  // 流式：逐条 yield assistant/tool 消息，供 UI 实时渲染
  stream(userMessage: Message): AsyncIterable<Message>;

  // 非流式：内部消费 stream 直到停止，返回完整消息列表
  run(userMessage: Message): Promise<Message[]>;
}
```

`stream` 的产物对应 demo 中的渲染循环：每个 yield 出的 message 含 `thinking` / `text` / `tool_use` 分片。

### 5.2 AgentContext

一次 `run`/`stream` 的可变状态容器，也是 Middleware 读写的对象。

```typescript
// agent/agent-context.ts
export interface AgentContext {
  readonly model: Model;
  messages: Message[];           // 唯一上下文数据源，随循环增长
  tools: Tool[];                 // Middleware 可增删（如 Skills 动态挂载）
  prompt: string;                // Middleware 可改写（如注入 <skill_system>）
  cwd: string;
  step: number;
  stop: boolean;                 // afterAgentStep 可置 true 提前终止
  skills?: Skill[];              // Skills Middleware 写入
  signal: AbortSignal;
}
```

### 5.3 think → act → observe 循环

```
beforeAgentRun                        ← 整个 run 开始前一次
loop while !stop && step < maxSteps:
  beforeAgentStep                     ← 每步开始
    beforeModel                       ← 发送给 Provider 前（可改 prompt/messages）
    think: model.stream(...)          ← 收集 assistant 消息（thinking/text/tool_use）
    if 无 tool_use → stop = true; break
    act: 并行执行所有 tool_use
      对每个工具: beforeToolUse → execute → afterToolUse
    observe: 把 tool_result 作为 role:"tool" 消息 append 回 messages
  afterAgentStep                      ← 每步结束
afterAgentRun                         ← 循环结束后一次
```

关键决策：

- 停止条件 = 模型本轮没有发起任何 `tool_use`（end_turn）。这就是「直到它决定停下来」的机器判据。
- `act` 阶段并行执行同一轮的多个工具调用（`Promise.all`），结果按原顺序回填，发挥 demo 强调的「parallel/sequential operations」。Bun 原生 async 在这里是关键收益点。
- `maxSteps` 是失控保护；`AbortSignal` 贯穿 model.stream 与 tool.execute，支持外部取消。

### 5.4 Middleware

```typescript
// agent/agent-middleware.ts
export interface Middleware {
  beforeAgentRun?(ctx: AgentContext): MaybePartial<AgentContext>;
  afterAgentRun?(ctx: AgentContext): MaybePartial<AgentContext>;
  beforeAgentStep?(ctx: AgentContext): MaybePartial<AgentContext>;
  afterAgentStep?(ctx: AgentContext): MaybePartial<AgentContext>;
  beforeModel?(ctx: AgentContext): MaybePartial<AgentContext>;
  beforeToolUse?(ctx: AgentContext, call: ToolCall): MaybePartial<ToolCall>;
  afterToolUse?(ctx: AgentContext, call: ToolCall, result: ToolResult): MaybePartial<ToolResult>;
}

type MaybePartial<T> = Partial<T> | void | Promise<Partial<T> | void>;
```

| Hook | 触发时机 |
| --- | --- |
| `beforeAgentRun` | 用户消息追加后、第一步前，一次 |
| `afterAgentRun` | Agent 即将停止时，一次 |
| `beforeAgentStep` | 每步开始、模型调用前 |
| `afterAgentStep` | 每步结束、所有工具完成后 |
| `beforeModel` | Model 上下文发送给 Provider 前 |
| `beforeToolUse` | 单个工具调用前 |
| `afterToolUse` | 单个工具调用完成后 |

机制：Hook 按数组顺序依次调用；每个 Hook 接收当前上下文，返回部分更新合并回 context，或返回 `void` 表示不修改。合并策略为浅合并（数组字段如 `tools`/`messages` 由 Middleware 自行取出再整体替换，避免歧义）。

### 5.5 内置 Skills Middleware

```typescript
// agent/skills/skills-middleware.ts
export function skillsMiddleware(opts: { skillsDir: string }): Middleware;
```

两个职责：

1. `beforeAgentRun`：扫描 `skillsDir` 下各子目录的 `SKILL.md`，解析 YAML frontmatter（`name`、`description`），把发现的 Skill 列表写入 `ctx.skills`。
2. `beforeModel`：向 `ctx.prompt` 注入 `<skill_system>` 块，列出可用 Skills 的 name/description，让 LLM 知道何时该用 `read_file` 按需加载完整 `SKILL.md` 正文。

Skill 是按需加载的 Markdown Playbook——只有匹配到任务时才被读全文，避免一次性塞满上下文。仓库已有 `skills/coding-plan` 与 `skills/deep-research-plan` 两个样例。

## 6. Layer 3 — Coding Agent（高层 API）

`createCodingAgent` 是对 `Agent` 的便捷封装，预装编码工具与 Skills Middleware，对应技术文档的快速上手示例。

```typescript
// coding/create-coding-agent.ts
export interface CreateCodingAgentOptions {
  model: Model;
  cwd?: string;
  skillsDir?: string;             // 默认 "./skills"
  extraTools?: Tool[];
  extraMiddlewares?: Middleware[];
}

export async function createCodingAgent(opts: CreateCodingAgentOptions): Promise<Agent> {
  const cwd = opts.cwd ?? process.cwd();
  return new Agent({
    model: opts.model,
    prompt: buildCodingPrompt(cwd),          // coding/prompt.ts
    tools: [...codingTools(), ...(opts.extraTools ?? [])],
    middlewares: [
      skillsMiddleware({ skillsDir: opts.skillsDir ?? "./skills" }),
      ...(opts.extraMiddlewares ?? []),
    ],
    cwd,
  });
}
```

两层 API 的定位关系：

- 低层 `new Agent(...)`（Layer 2）：完全可控，自带 prompt/tools/middlewares，适合自定义领域 Agent。
- 高层 `createCodingAgent(...)`（Layer 3）：零配置开箱即用，内部就是用低层 API 拼装。高层是低层的一个「预设」，二者不是竞争关系。

默认编码工具集（对应 demo.md 的 tools 列表 + 文档的 read/write/str_replace/bash）：

`bash`、`file_info`、`list_files`、`glob_search`、`grep_search`、`mkdir`、`move_path`、`read_file`、`write_file`、`str_replace`、`apply_patch`、`todo`，以及可选的 `ask_user_question`。

默认 Prompt 要素（提炼自 demo.md system prompt）：

- `<agent>` 角色声明 + 工作目录 `<working_directory dir="${cwd}/" />`。
- `<tool_usage>`：先探查目录再假设路径、改前先读、优先 `apply_patch`、失败不要重复同样的无效调用、用错误码决定下一步。
- `<notes>`：不擅自起本地静态服务器、简单问候直接简答即停。

## 7. Community — OpenAI Provider

```typescript
// community/openai/openai-model-provider.ts
export class OpenAIModelProvider implements ModelProvider {
  constructor(opts: { baseURL: string; apiKey: string });
  stream(req: ModelRequest): AsyncIterable<ModelStreamChunk>;
}
```

职责：

- 用 `openai` SDK 的 chat.completions（流式）发请求，兼容任何 OpenAI 兼容端点（baseURL 可配）。
- 把 OpenAI 的 stream delta（`choices[].delta.content` / `tool_calls` / reasoning）翻译成 `ModelStreamChunk`。
- 把 Helixent 的 `Tool[]` schema 转成 OpenAI 的 `tools` 参数；把 `Message[]` 转成 OpenAI messages 格式（含 tool_call / tool 角色映射）。

核心库不在 dependencies 里硬依赖 `openai`——它放在 community 入口，由使用方安装并注入，保持 foundation/agent/coding 的纯净。

## 8. 端到端数据流（以技术文档示例为准）

```
用户: "在当前目录创建一个 hello world Web 服务器"
  │
  ▼
createCodingAgent({ model })           # 装配 prompt + 12 个工具 + skillsMiddleware
  │
  ▼
agent.stream(userMessage)
  │
  ├─ beforeAgentRun: skillsMiddleware 扫描 skills/ → ctx.skills
  │
  ├─ Step 1:
  │   beforeModel: 注入 <skill_system>
  │   think  → assistant: thinking + tool_use(list_files)
  │   act    → list_files.execute() → ToolResult
  │   observe→ append role:"tool" message
  │
  ├─ Step 2:
  │   think  → assistant: tool_use(write_file: server.ts)
  │   act    → write_file.execute()
  │   observe→ append result
  │
  ├─ Step 3:
  │   think  → assistant: text "已创建 server.ts ..."（无 tool_use）
  │   stop = true
  │
  └─ afterAgentRun
  │
  ▼
调用方 for-await 消费每个 message，按 content.type 渲染 thinking/text/tool_use
```

## 9. 关键设计权衡

- 为什么不抽象非流式接口？流式是超集，非流式由聚合流得到；Provider 只实现一次 `stream`，减少契约面。
- 为什么停止条件用「无 tool_use」而非显式 finish 工具？让模型推理能力吸收流程控制，符合文档「不用 LangGraph、不引入图式编排」的取向。
- 为什么 community 解耦而非内置 Provider？保证 foundation 零第三方依赖，未来加 Anthropic Provider 不影响核心；也便于 `bun build --compile` 产出精简二进制。
- Middleware 返回浅合并 vs 直接 mutate？返回 partial 更可测、更易组合，副作用集中在合并点，避免多个 Middleware 互相踩 context。

## 10. 落地步骤（建议顺序）

1. Foundation：先定 `Message`/`ContentPart`/`ToolResult` 类型与 `Model`/`ModelProvider` 接口——这是全系统契约，先冻结。
2. Community/OpenAI：实现 `OpenAIModelProvider.stream` 的归一化，用一个最小脚本验证 chunk 输出正确。
3. Agent Loop：实现 `loop.ts` 的单步与循环、`Agent.stream/run`、Middleware 调度。
4. Middleware + Skills：实现 Hook 调度与 `skillsMiddleware`，接上仓库已有的 `skills/`。
5. Coding：实现 12 个工具 + `buildCodingPrompt` + `createCodingAgent`，跑通技术文档的 hello world 示例。
6. CLI / Roadmap：交互式入口、Print Mode、Sessioning、Sub-agent 逐步补齐。

## 11. Roadmap 接口预留

- Sub-agent / Agent Team：`ToolContext` 预留生成子 Agent 的句柄；子 Agent 复用同一 `Agent` 类，拥有独立 context 与 tools。
- Sessioning：在 `AgentContext.messages` 之上加可插拔的持久化（本地文件），不改循环逻辑。
- Print Mode：纯消费侧——基于 `stream` 的 message 分片做富终端渲染，不侵入核心。
- CLI：`src/cli` 包装 `createCodingAgent` + Print Mode + Sessioning。
