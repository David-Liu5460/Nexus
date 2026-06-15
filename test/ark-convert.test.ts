import { describe, expect, test } from "bun:test";

import type { Message } from "../src/foundation/index.ts";
import { toArkInput } from "../src/community/ark/convert.ts";

describe("toArkInput", () => {
  test("system message becomes instructions, not input", () => {
    const messages: Message[] = [
      { role: "system", content: [{ type: "text", text: "be helpful" }] },
      { role: "user", content: [{ type: "text", text: "hi" }] },
    ];
    const { instructions, input } = toArkInput(messages);
    expect(instructions).toBe("be helpful");
    expect(input).toHaveLength(1);
    expect(input[0]!.role).toBe("user");
    expect(input[0]!.content?.[0]).toEqual({ type: "input_text", text: "hi" });
  });

  test("assistant tool_use becomes function_call with type and status", () => {
    const messages: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "calling" },
          { type: "tool_use", id: "c1", name: "get_weather", input: { city: "BJ" } },
        ],
      },
    ];
    const { input } = toArkInput(messages);
    // First the assistant message item, then the function_call item.
    const msgItem = input.find((i) => i.type === "message");
    const fcItem = input.find((i) => i.type === "function_call");
    expect(msgItem?.status).toBe("completed");
    expect(msgItem?.role).toBe("assistant");
    expect(fcItem).toMatchObject({
      type: "function_call",
      call_id: "c1",
      name: "get_weather",
      arguments: JSON.stringify({ city: "BJ" }),
      status: "completed",
    });
  });

  test("tool result becomes function_call_output keyed by call id", () => {
    const messages: Message[] = [
      {
        role: "tool",
        content: [
          { type: "tool_result", toolUseId: "c1", result: { ok: true, content: "sunny" } },
        ],
      },
    ];
    const { input } = toArkInput(messages);
    expect(input[0]).toEqual({
      type: "function_call_output",
      call_id: "c1",
      output: "sunny",
    });
  });

  test("failed tool result is serialized as an ERROR string", () => {
    const messages: Message[] = [
      {
        role: "tool",
        content: [
          {
            type: "tool_result",
            toolUseId: "c2",
            result: { ok: false, error: "boom", code: "x" },
          },
        ],
      },
    ];
    const { input } = toArkInput(messages);
    expect(input[0]!.output).toBe("ERROR: boom");
  });
});
