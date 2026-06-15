import { describe, expect, test } from "bun:test";

import type { Message, ModelStreamChunk } from "../src/foundation/index.ts";
import { toOpenAIMessages } from "../src/community/openai/convert.ts";
import {
  normalizeOpenAIStream,
  type OpenAIChunk,
} from "../src/community/openai/openai-model-provider.ts";

async function* feed(chunks: OpenAIChunk[]): AsyncIterable<OpenAIChunk> {
  for (const c of chunks) yield c;
}

async function collect(
  chunks: AsyncIterable<ModelStreamChunk>,
): Promise<ModelStreamChunk[]> {
  const out: ModelStreamChunk[] = [];
  for await (const c of chunks) out.push(c);
  return out;
}

describe("toOpenAIMessages", () => {
  test("maps roles and flattens text content", () => {
    const messages: Message[] = [
      { role: "system", content: [{ type: "text", text: "sys" }] },
      { role: "user", content: [{ type: "text", text: "hello" }] },
    ];
    const out = toOpenAIMessages(messages);
    expect(out).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "hello" },
    ]);
  });

  test("assistant tool_use becomes tool_calls", () => {
    const messages: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "tool_use", id: "c1", name: "f", input: { a: 1 } },
        ],
      },
    ];
    const out = toOpenAIMessages(messages);
    expect(out[0]!.tool_calls?.[0]).toEqual({
      id: "c1",
      type: "function",
      function: { name: "f", arguments: JSON.stringify({ a: 1 }) },
    });
  });

  test("tool result becomes a tool-role message with tool_call_id", () => {
    const messages: Message[] = [
      {
        role: "tool",
        content: [
          { type: "tool_result", toolUseId: "c1", result: { ok: true, content: "r" } },
        ],
      },
    ];
    const out = toOpenAIMessages(messages);
    expect(out[0]).toEqual({ role: "tool", tool_call_id: "c1", content: "r" });
  });
});

describe("normalizeOpenAIStream", () => {
  test("text-only stream ends with end_turn", async () => {
    const chunks = await collect(
      normalizeOpenAIStream(
        feed([
          { choices: [{ delta: { content: "Hel" } }] },
          { choices: [{ delta: { content: "lo" } }] },
          { choices: [{ delta: {}, finish_reason: "stop" }] },
        ]),
      ),
    );
    expect(chunks).toEqual([
      { type: "text_delta", text: "Hel" },
      { type: "text_delta", text: "lo" },
      { type: "message_stop", stopReason: "end_turn" },
    ]);
  });

  test("reasoning_content maps to thinking_delta", async () => {
    const chunks = await collect(
      normalizeOpenAIStream(
        feed([{ choices: [{ delta: { reasoning_content: "hmm" } }] }]),
      ),
    );
    expect(chunks[0]).toEqual({ type: "thinking_delta", thinking: "hmm" });
  });

  test("accumulates tool_call argument deltas by index", async () => {
    const chunks = await collect(
      normalizeOpenAIStream(
        feed([
          {
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 0, id: "c1", function: { name: "get_weather", arguments: '{"ci' } },
                  ],
                },
              },
            ],
          },
          {
            choices: [
              { delta: { tool_calls: [{ index: 0, function: { arguments: 'ty":"BJ"}' } }] } },
            ],
          },
          { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
        ]),
      ),
    );
    expect(chunks).toContainEqual({
      type: "tool_use",
      id: "c1",
      name: "get_weather",
      input: { city: "BJ" },
    });
    expect(chunks.at(-1)).toEqual({ type: "message_stop", stopReason: "tool_use" });
  });

  test("malformed tool-call arguments fall back to empty input", async () => {
    const chunks = await collect(
      normalizeOpenAIStream(
        feed([
          {
            choices: [
              {
                delta: {
                  tool_calls: [{ index: 0, id: "c1", function: { name: "f", arguments: "{not json" } }],
                },
              },
            ],
          },
        ]),
      ),
    );
    const toolUse = chunks.find((c) => c.type === "tool_use");
    expect(toolUse).toEqual({ type: "tool_use", id: "c1", name: "f", input: {} });
  });
});
