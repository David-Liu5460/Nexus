import { describe, expect, test } from "bun:test";

import { Agent } from "../src/agent/index.ts";
import type { Middleware } from "../src/agent/index.ts";
import {
  Model,
  defineTool,
  userText,
  type Message,
  type ModelStreamChunk,
  type Tool,
  type ToolResult,
} from "../src/foundation/index.ts";
import { MockModelProvider, textTurn, toolTurn } from "./mock-model-provider.ts";

function makeAgent(
  turns: ModelStreamChunk[][],
  opts: { tools?: Tool[]; middlewares?: Middleware[] } = {},
) {
  const provider = new MockModelProvider(turns);
  const model = new Model("mock", provider);
  const agent = new Agent({
    model,
    prompt: "test-system-prompt",
    tools: opts.tools,
    middlewares: opts.middlewares,
  });
  return { agent, provider };
}

describe("Agent ReAct loop", () => {
  test("stops immediately when the model emits no tool_use", async () => {
    const { agent, provider } = makeAgent([textTurn("hello")]);

    const messages = await agent.run(userText("hi"));

    expect(messages).toHaveLength(1);
    expect(messages[0]!.role).toBe("assistant");
    expect(messages[0]!.content).toEqual([{ type: "text", text: "hello" }]);
    // One model call only — loop halted after the no-tool turn.
    expect(provider.requests).toHaveLength(1);
  });

  test("runs a tool then finishes on the next turn", async () => {
    const echo = defineTool({
      name: "echo",
      description: "echoes input",
      parameters: {},
      execute: async (input: { value: string }) => ({ ok: true, content: input.value }),
    });

    const { agent, provider } = makeAgent(
      [
        toolTurn([{ id: "c1", name: "echo", input: { value: "pong" } }]),
        textTurn("done"),
      ],
      { tools: [echo] },
    );

    const messages = await agent.run(userText("ping"));

    // assistant(tool_use) -> tool(result) -> assistant(text)
    expect(messages).toHaveLength(3);
    expect(messages[0]!.content[0]!.type).toBe("tool_use");

    const toolMsg = messages[1]!;
    expect(toolMsg.role).toBe("tool");
    const part = toolMsg.content[0]!;
    expect(part.type).toBe("tool_result");
    if (part.type === "tool_result") {
      expect(part.toolUseId).toBe("c1");
      expect(part.result).toEqual({ ok: true, content: "pong" });
    }

    expect(messages[2]!.content).toEqual([{ type: "text", text: "done" }]);
    expect(provider.requests).toHaveLength(2);
  });

  test("executes multiple tool calls in one turn in parallel", async () => {
    const order: string[] = [];
    const slow = defineTool({
      name: "slow",
      description: "resolves after a delay",
      parameters: {},
      execute: async (input: { id: string; ms: number }) => {
        await new Promise((r) => setTimeout(r, input.ms));
        order.push(input.id);
        return { ok: true, content: input.id };
      },
    });

    const { agent } = makeAgent(
      [
        toolTurn([
          { id: "a", name: "slow", input: { id: "a", ms: 30 } },
          { id: "b", name: "slow", input: { id: "b", ms: 5 } },
        ]),
        textTurn("ok"),
      ],
      { tools: [slow] },
    );

    const messages = await agent.run(userText("go"));

    // Parallel: faster call (b) finishes first despite being listed second.
    expect(order).toEqual(["b", "a"]);
    // Results are folded back in original call order.
    const toolMsg = messages[1]!;
    const ids = toolMsg.content.map((p) =>
      p.type === "tool_result" ? p.toolUseId : null,
    );
    expect(ids).toEqual(["a", "b"]);
  });

  test("unknown tool yields an error result without throwing", async () => {
    const { agent } = makeAgent([
      toolTurn([{ id: "x", name: "missing", input: {} }]),
      textTurn("recovered"),
    ]);

    const messages = await agent.run(userText("call missing"));
    const part = messages[1]!.content[0]!;
    expect(part.type).toBe("tool_result");
    if (part.type === "tool_result") {
      expect(part.result).toEqual({
        ok: false,
        error: "Unknown tool: missing",
        code: "unknown_tool",
      });
    }
  });

  test("a thrown tool error is captured as an error result", async () => {
    const boom = defineTool({
      name: "boom",
      description: "throws",
      parameters: {},
      execute: async () => {
        throw new Error("kaboom");
      },
    });

    const { agent } = makeAgent(
      [toolTurn([{ id: "1", name: "boom", input: {} }]), textTurn("ok")],
      { tools: [boom] },
    );

    const messages = await agent.run(userText("boom"));
    const part = messages[1]!.content[0]!;
    if (part.type === "tool_result") {
      expect(part.result).toEqual({ ok: false, error: "kaboom", code: "tool_threw" });
    }
  });

  test("respects maxSteps as a runaway guard", async () => {
    const loopTool = defineTool({
      name: "loop",
      description: "always called",
      parameters: {},
      execute: async () => ({ ok: true, content: "again" }),
    });
    // Provider always asks for the tool, never ends the turn.
    const provider = new MockModelProvider([]);
    const alwaysToolProvider = {
      requests: provider.requests,
      async *stream(req: Parameters<typeof provider.stream>[0]) {
        provider.requests.push(req);
        yield { type: "tool_use", id: "z", name: "loop", input: {} } as const;
        yield { type: "message_stop", stopReason: "tool_use" } as const;
      },
    };
    const model = new Model("mock", alwaysToolProvider);
    const agent = new Agent({
      model,
      prompt: "p",
      tools: [loopTool],
      maxSteps: 3,
    });

    await agent.run(userText("spin"));
    expect(alwaysToolProvider.requests).toHaveLength(3);
  });
});

describe("Middleware hooks", () => {
  test("hooks fire in order across the run", async () => {
    const events: string[] = [];
    const recorder: Middleware = {
      beforeAgentRun: () => void events.push("beforeAgentRun"),
      beforeAgentStep: () => void events.push("beforeAgentStep"),
      beforeModel: () => void events.push("beforeModel"),
      afterAgentStep: () => void events.push("afterAgentStep"),
      afterAgentRun: () => void events.push("afterAgentRun"),
    };

    const { agent } = makeAgent([textTurn("hi")], { middlewares: [recorder] });
    await agent.run(userText("x"));

    expect(events).toEqual([
      "beforeAgentRun",
      "beforeAgentStep",
      "beforeModel",
      "afterAgentStep",
      "afterAgentRun",
    ]);
  });

  test("beforeModel can rewrite the prompt seen by the model", async () => {
    const inject: Middleware = {
      beforeModel: (ctx) => ({ prompt: ctx.prompt + " [injected]" }),
    };
    const { agent, provider } = makeAgent([textTurn("ok")], { middlewares: [inject] });
    await agent.run(userText("x"));

    const systemMsg = provider.requests[0]!.messages[0]!;
    const part = systemMsg.content[0]!;
    expect(part.type === "text" && part.text).toBe("test-system-prompt [injected]");
  });

  test("afterToolUse can transform a tool result", async () => {
    const echo = defineTool({
      name: "echo",
      description: "echo",
      parameters: {},
      execute: async () => ({ ok: true, content: "raw" }),
    });
    const rewrite: Middleware = {
      afterToolUse: (_ctx, _call, result): ToolResult =>
        result.ok ? { ok: true, content: result.content.toUpperCase() } : result,
    };

    const { agent } = makeAgent(
      [toolTurn([{ id: "c1", name: "echo", input: {} }]), textTurn("done")],
      { tools: [echo], middlewares: [rewrite] },
    );
    const messages = await agent.run(userText("x"));
    const part = messages[1]!.content[0]!;
    if (part.type === "tool_result" && part.result.ok) {
      expect(part.result.content).toBe("RAW");
    }
  });

  test("beforeToolUse can rewrite the tool call input", async () => {
    const capture = defineTool({
      name: "capture",
      description: "captures input",
      parameters: {},
      execute: async (input: Record<string, unknown>) => {
        return { ok: true, content: JSON.stringify(input) };
      },
    });
    const patch: Middleware = {
      beforeToolUse: (_ctx, call) => ({ input: { ...call.input, patched: true } }),
    };

    const { agent } = makeAgent(
      [toolTurn([{ id: "c1", name: "capture", input: { a: 1 } }]), textTurn("done")],
      { tools: [capture], middlewares: [patch] },
    );
    const messages = await agent.run(userText("x"));
    const part = messages[1]!.content[0]!;
    if (part.type === "tool_result" && part.result.ok) {
      expect(JSON.parse(part.result.content)).toEqual({ a: 1, patched: true });
    }
  });
});

describe("streaming", () => {
  test("stream yields messages incrementally in loop order", async () => {
    const echo = defineTool({
      name: "echo",
      description: "echo",
      parameters: {},
      execute: async () => ({ ok: true, content: "r" }),
    });
    const { agent } = makeAgent(
      [toolTurn([{ id: "c1", name: "echo", input: {} }]), textTurn("end")],
      { tools: [echo] },
    );

    const roles: Message["role"][] = [];
    for await (const msg of agent.stream(userText("x"))) {
      roles.push(msg.role);
    }
    expect(roles).toEqual(["assistant", "tool", "assistant"]);
  });
});
