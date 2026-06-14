import type {
  ContentPart,
  Message,
  Model,
  Tool,
  ToolCall,
  ToolContext,
  ToolResult,
} from "../foundation/index.ts";
import type { AgentContext } from "./agent-context.ts";
import type { Middleware } from "./agent-middleware.ts";

export interface AgentOptions {
  model: Model;
  prompt: string;
  messages?: Message[];
  tools?: Tool[];
  middlewares?: Middleware[];
  cwd?: string;
  maxSteps?: number;
}

const DEFAULT_MAX_STEPS = 50;

export class Agent {
  private readonly model: Model;
  private readonly prompt: string;
  private readonly initialMessages: Message[];
  private readonly tools: Tool[];
  private readonly middlewares: Middleware[];
  private readonly cwd: string;
  private readonly maxSteps: number;

  constructor(options: AgentOptions) {
    this.model = options.model;
    this.prompt = options.prompt;
    this.initialMessages = options.messages ?? [];
    this.tools = options.tools ?? [];
    this.middlewares = options.middlewares ?? [];
    this.cwd = options.cwd ?? process.cwd();
    this.maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS;
  }

  /** Run the loop to completion and return every message produced this run. */
  async run(userMessage: Message, signal?: AbortSignal): Promise<Message[]> {
    const produced: Message[] = [];
    for await (const message of this.stream(userMessage, signal)) {
      produced.push(message);
    }
    return produced;
  }

  /** Stream the ReAct loop: yields each assistant/tool message as it is produced. */
  async *stream(
    userMessage: Message,
    signal?: AbortSignal,
  ): AsyncGenerator<Message> {
    const ctx: AgentContext = {
      model: this.model,
      messages: [...this.initialMessages, userMessage],
      tools: [...this.tools],
      prompt: this.prompt,
      cwd: this.cwd,
      step: 0,
      stop: false,
      signal: signal ?? new AbortController().signal,
    };

    await this.runHook("beforeAgentRun", ctx);

    while (!ctx.stop && ctx.step < this.maxSteps) {
      ctx.step += 1;
      await this.runHook("beforeAgentStep", ctx);
      await this.runHook("beforeModel", ctx);

      // think: collect one assistant turn from the model stream.
      const { message, toolCalls } = await this.think(ctx);
      ctx.messages.push(message);
      yield message;

      if (toolCalls.length === 0) {
        ctx.stop = true;
        await this.runHook("afterAgentStep", ctx);
        break;
      }

      // act: run all tool calls of this turn in parallel.
      const results = await this.act(ctx, toolCalls);

      // observe: fold each result back as a tool message.
      const toolMessage: Message = {
        role: "tool",
        content: results.map<ContentPart>(({ call, result }) => ({
          type: "tool_result",
          toolUseId: call.id,
          result,
        })),
      };
      ctx.messages.push(toolMessage);
      yield toolMessage;

      await this.runHook("afterAgentStep", ctx);
    }

    await this.runHook("afterAgentRun", ctx);
  }

  private async think(
    ctx: AgentContext,
  ): Promise<{ message: Message; toolCalls: ToolCall[] }> {
    const content: ContentPart[] = [];
    const toolCalls: ToolCall[] = [];
    let textBuffer = "";
    let thinkingBuffer = "";

    const stream = ctx.model.stream({
      messages: [
        { role: "system", content: [{ type: "text", text: ctx.prompt }] },
        ...ctx.messages,
      ],
      tools: ctx.tools.map((t) => t.schema),
      signal: ctx.signal,
    });

    for await (const chunk of stream) {
      switch (chunk.type) {
        case "thinking_delta":
          thinkingBuffer += chunk.thinking;
          break;
        case "text_delta":
          textBuffer += chunk.text;
          break;
        case "tool_use":
          toolCalls.push({ id: chunk.id, name: chunk.name, input: chunk.input });
          break;
        case "message_stop":
          break;
      }
    }

    if (thinkingBuffer) content.push({ type: "thinking", thinking: thinkingBuffer });
    if (textBuffer) content.push({ type: "text", text: textBuffer });
    for (const call of toolCalls) {
      content.push({ type: "tool_use", id: call.id, name: call.name, input: call.input });
    }

    return { message: { role: "assistant", content }, toolCalls };
  }

  private async act(
    ctx: AgentContext,
    toolCalls: ToolCall[],
  ): Promise<Array<{ call: ToolCall; result: ToolResult }>> {
    const toolCtx: ToolContext = { cwd: ctx.cwd, signal: ctx.signal };

    return Promise.all(
      toolCalls.map(async (rawCall) => {
        const call = (await this.runToolHook("beforeToolUse", ctx, rawCall)) ?? rawCall;
        const tool = ctx.tools.find((t) => t.schema.name === call.name);

        let result: ToolResult;
        if (!tool) {
          result = { ok: false, error: `Unknown tool: ${call.name}`, code: "unknown_tool" };
        } else {
          try {
            result = await tool.execute(call.input, toolCtx);
          } catch (err) {
            result = {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
              code: "tool_threw",
            };
          }
        }

        const merged = await this.runAfterToolHook(ctx, call, result);
        return { call, result: merged ?? result };
      }),
    );
  }

  private async runHook(
    name: "beforeAgentRun" | "afterAgentRun" | "beforeAgentStep" | "afterAgentStep" | "beforeModel",
    ctx: AgentContext,
  ): Promise<void> {
    for (const mw of this.middlewares) {
      const hook = mw[name];
      if (!hook) continue;
      const update = await hook.call(mw, ctx);
      if (update) Object.assign(ctx, update);
    }
  }

  private async runToolHook(
    name: "beforeToolUse",
    ctx: AgentContext,
    call: ToolCall,
  ): Promise<ToolCall | undefined> {
    let current = call;
    for (const mw of this.middlewares) {
      const hook = mw[name];
      if (!hook) continue;
      const update = await hook.call(mw, ctx, current);
      if (update) current = { ...current, ...update };
    }
    return current;
  }

  private async runAfterToolHook(
    ctx: AgentContext,
    call: ToolCall,
    result: ToolResult,
  ): Promise<ToolResult | undefined> {
    let current = result;
    for (const mw of this.middlewares) {
      if (!mw.afterToolUse) continue;
      const update = await mw.afterToolUse(ctx, call, current);
      if (update) current = update as ToolResult;
    }
    return current;
  }
}
