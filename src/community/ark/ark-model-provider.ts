import type {
  ModelProvider,
  ModelRequest,
  ModelStreamChunk,
} from "../../foundation/index.ts";
import { toArkInput } from "./convert.ts";

export interface ArkModelProviderOptions {
  apiKey: string;
  baseURL?: string;
}

const DEFAULT_BASE_URL = "https://ark.cn-beijing.volces.com/api/v3";

/**
 * ModelProvider for Volcano Ark (Doubao) using the OpenAI-compatible
 * Responses API with SSE streaming.
 */
export class ArkModelProvider implements ModelProvider {
  private readonly apiKey: string;
  private readonly baseURL: string;

  constructor(opts: ArkModelProviderOptions) {
    this.apiKey = opts.apiKey;
    this.baseURL = opts.baseURL ?? DEFAULT_BASE_URL;
  }

  async *stream(req: ModelRequest): AsyncIterable<ModelStreamChunk> {
    const { instructions, input } = toArkInput(req.messages);

    const body: Record<string, unknown> = {
      model: req.model,
      stream: true,
      input,
    };
    if (instructions) body.instructions = instructions;
    if (req.tools && req.tools.length > 0) {
      body.tools = req.tools.map((t) => ({
        type: "function",
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      }));
    }
    if (req.config?.max_tokens) body.max_output_tokens = req.config.max_tokens;
    if (req.config?.temperature !== undefined) body.temperature = req.config.temperature;

    const res = await fetch(`${this.baseURL}/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: req.signal,
    });

    if (!res.ok || !res.body) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Ark request failed: ${res.status} ${res.statusText} ${detail}`);
    }

    // function_call items are assembled across events keyed by item id.
    const calls = new Map<string, { call_id: string; name: string; args: string }>();
    let stopReason: "end_turn" | "tool_use" = "end_turn";

    for await (const event of parseSSE(res.body)) {
      const data = event.data;
      if (!data || data === "[DONE]") continue;

      let evt: Record<string, any>;
      try {
        evt = JSON.parse(data);
      } catch {
        continue;
      }

      switch (evt.type) {
        case "response.reasoning_summary_text.delta":
          if (evt.delta) yield { type: "thinking_delta", thinking: evt.delta };
          break;

        case "response.output_text.delta":
          if (evt.delta) yield { type: "text_delta", text: evt.delta };
          break;

        case "response.output_item.added":
          if (evt.item?.type === "function_call") {
            calls.set(evt.item.id, {
              call_id: evt.item.call_id,
              name: evt.item.name,
              args: "",
            });
          }
          break;

        case "response.function_call_arguments.done": {
          const entry = calls.get(evt.item_id);
          if (entry) entry.args = evt.arguments ?? entry.args;
          break;
        }

        case "response.completed":
          stopReason = calls.size > 0 ? "tool_use" : "end_turn";
          break;
      }
    }

    for (const entry of calls.values()) {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = entry.args ? JSON.parse(entry.args) : {};
      } catch {
        parsed = {};
      }
      yield { type: "tool_use", id: entry.call_id, name: entry.name, input: parsed };
    }

    yield { type: "message_stop", stopReason };
  }
}

interface SSEEvent {
  event?: string;
  data: string;
}

/** Minimal SSE parser over a fetch ReadableStream. */
async function* parseSSE(body: ReadableStream<Uint8Array>): AsyncIterable<SSEEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const raw = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);

        let event: string | undefined;
        const dataLines: string[] = [];
        for (const line of raw.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length > 0) {
          yield { event, data: dataLines.join("\n") };
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
