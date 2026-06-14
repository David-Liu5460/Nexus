export interface ToolSchema {
  name: string;
  description: string;
  /** JSON Schema describing the tool's input object. */
  parameters: Record<string, unknown>;
}

export interface ToolContext {
  cwd: string;
  signal: AbortSignal;
}

export type ToolResult =
  | { ok: true; content: string }
  | { ok: false; error: string; code?: string };

/** A single tool invocation requested by the model within one step. */
export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}
