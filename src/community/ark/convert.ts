import type { Message } from "../../foundation/index.ts";

/** Ark Responses API input item. */
export interface ArkInputItem {
  role?: "user" | "assistant";
  type?: string;
  content?: Array<Record<string, unknown>>;
  // function_call
  call_id?: string;
  name?: string;
  arguments?: string;
  status?: string;
  // function_call_output
  output?: string;
}

/**
 * Convert Helixent messages into the Ark Responses `input` array.
 * The system prompt is returned separately as `instructions`.
 */
export function toArkInput(messages: Message[]): {
  instructions: string;
  input: ArkInputItem[];
} {
  let instructions = "";
  const input: ArkInputItem[] = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      const text = msg.content
        .map((p) => (p.type === "text" ? p.text : ""))
        .join("");
      instructions = instructions ? `${instructions}\n${text}` : text;
      continue;
    }

    if (msg.role === "user") {
      input.push({
        role: "user",
        content: msg.content.flatMap((p) =>
          p.type === "text" ? [{ type: "input_text", text: p.text }] : [],
        ),
      });
      continue;
    }

    if (msg.role === "assistant") {
      const textParts = msg.content.flatMap((p) =>
        p.type === "text" ? [{ type: "output_text", text: p.text }] : [],
      );
      if (textParts.length > 0) {
        input.push({
          type: "message",
          role: "assistant",
          content: textParts,
          status: "completed",
        });
      }
      for (const p of msg.content) {
        if (p.type === "tool_use") {
          input.push({
            type: "function_call",
            call_id: p.id,
            name: p.name,
            arguments: JSON.stringify(p.input),
            status: "completed",
          });
        }
      }
      continue;
    }

    if (msg.role === "tool") {
      for (const p of msg.content) {
        if (p.type === "tool_result") {
          const output = p.result.ok ? p.result.content : `ERROR: ${p.result.error}`;
          input.push({
            type: "function_call_output",
            call_id: p.toolUseId,
            output,
          });
        }
      }
    }
  }

  return { instructions, input };
}
