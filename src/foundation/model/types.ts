import type { Message } from "../message/content.ts";
import type { ToolSchema } from "../tool/types.ts";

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

export type StopReason = "end_turn" | "tool_use" | "max_tokens";

/** Normalized streaming unit. Every provider maps its native protocol to this. */
export type ModelStreamChunk =
  | { type: "text_delta"; text: string }
  | { type: "thinking_delta"; thinking: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "message_stop"; stopReason: StopReason };
