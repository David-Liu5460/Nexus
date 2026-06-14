import type { Message, MessageRole, ContentPart } from "./content.ts";

export type { Message, MessageRole, ContentPart };

export function userText(text: string): Message {
  return { role: "user", content: [{ type: "text", text }] };
}

export function assistantText(text: string): Message {
  return { role: "assistant", content: [{ type: "text", text }] };
}

export function systemText(text: string): Message {
  return { role: "system", content: [{ type: "text", text }] };
}
