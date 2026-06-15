import type { Message } from "../../foundation/index.ts";

export interface OpenAIMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

/** Convert Helixent messages into OpenAI chat.completions message format. */
export function toOpenAIMessages(messages: Message[]): OpenAIMessage[] {
  const out: OpenAIMessage[] = [];

  for (const msg of messages) {
    if (msg.role === "system" || msg.role === "user") {
      const text = msg.content
        .map((p) => (p.type === "text" ? p.text : ""))
        .join("");
      out.push({ role: msg.role, content: text });
      continue;
    }

    if (msg.role === "assistant") {
      const text = msg.content
        .map((p) => (p.type === "text" ? p.text : ""))
        .join("");
      const toolCalls = msg.content
        .filter((p) => p.type === "tool_use")
        .map((p) => {
          const call = p as Extract<typeof p, { type: "tool_use" }>;
          return {
            id: call.id,
            type: "function" as const,
            function: { name: call.name, arguments: JSON.stringify(call.input) },
          };
        });
      const entry: OpenAIMessage = { role: "assistant", content: text || null };
      if (toolCalls.length > 0) entry.tool_calls = toolCalls;
      out.push(entry);
      continue;
    }

    if (msg.role === "tool") {
      for (const p of msg.content) {
        if (p.type === "tool_result") {
          out.push({
            role: "tool",
            tool_call_id: p.toolUseId,
            content: p.result.ok ? p.result.content : `ERROR: ${p.result.error}`,
          });
        }
      }
    }
  }

  return out;
}
