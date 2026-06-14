import type { ToolContext, ToolResult, ToolSchema } from "./types.ts";

export interface Tool<I = Record<string, unknown>> {
  schema: ToolSchema;
  execute(input: I, ctx: ToolContext): Promise<ToolResult>;
}

export function defineTool<I = Record<string, unknown>>(def: {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (input: I, ctx: ToolContext) => Promise<ToolResult>;
}): Tool<I> {
  return {
    schema: {
      name: def.name,
      description: def.description,
      parameters: def.parameters,
    },
    execute: def.execute,
  };
}
