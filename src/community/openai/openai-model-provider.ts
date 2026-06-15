import OpenAI from "openai";

import type {
  ModelProvider,
  ModelRequest,
  ModelStreamChunk,
} from "../../foundation/index.ts";
import { toOpenAIMessages } from "./convert.ts";

export interface OpenAIModelProviderOptions {
  apiKey: string;
  baseURL?: string;
}

/** Minimal shape of an OpenAI chat.completions streaming chunk. */
export interface OpenAIChunk {
  choices: Array<{
    delta: {
      content?: string | null;
      reasoning_content?: string | null;
      tool_calls?: Array<{
        index: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
    finish_reason?: string | null;
  }>;
}

/**
 * Normalize a stream of OpenAI chat.completions chunks into Helixent chunks.
 * Tool-call deltas are accumulated by index and flushed at the end.
 */
export async function* normalizeOpenAIStream(
  chunks: AsyncIterable<OpenAIChunk>,
): AsyncIterable<ModelStreamChunk> {
  const toolAcc = new Map<number, { id: string; name: string; args: string }>();
  let sawToolCall = false;

  for await (const chunk of chunks) {
    const choice = chunk.choices[0];
    if (!choice) continue;
    const delta = choice.delta;

    if (delta.reasoning_content) {
      yield { type: "thinking_delta", thinking: delta.reasoning_content };
    }
    if (delta.content) {
      yield { type: "text_delta", text: delta.content };
    }
    if (delta.tool_calls) {
      sawToolCall = true;
      for (const tc of delta.tool_calls) {
        const entry = toolAcc.get(tc.index) ?? { id: "", name: "", args: "" };
        if (tc.id) entry.id = tc.id;
        if (tc.function?.name) entry.name = tc.function.name;
        if (tc.function?.arguments) entry.args += tc.function.arguments;
        toolAcc.set(tc.index, entry);
      }
    }
  }

  for (const entry of toolAcc.values()) {
    let input: Record<string, unknown> = {};
    try {
      input = entry.args ? JSON.parse(entry.args) : {};
    } catch {
      input = {};
    }
    yield { type: "tool_use", id: entry.id, name: entry.name, input };
  }

  yield {
    type: "message_stop",
    stopReason: sawToolCall ? "tool_use" : "end_turn",
  };
}

export class OpenAIModelProvider implements ModelProvider {
  private readonly client: OpenAI;

  constructor(opts: OpenAIModelProviderOptions) {
    this.client = new OpenAI({ apiKey: opts.apiKey, baseURL: opts.baseURL });
  }

  async *stream(req: ModelRequest): AsyncIterable<ModelStreamChunk> {
    const tools = req.tools?.map((t) => ({
      type: "function" as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));

    const stream = await this.client.chat.completions.create({
      model: req.model,
      stream: true,
      messages: toOpenAIMessages(req.messages) as never,
      ...(tools && tools.length > 0 ? { tools } : {}),
      ...(req.config?.max_tokens ? { max_tokens: req.config.max_tokens } : {}),
      ...(req.config?.temperature !== undefined
        ? { temperature: req.config.temperature }
        : {}),
    });

    yield* normalizeOpenAIStream(stream as AsyncIterable<OpenAIChunk>);
  }
}
