import type { ToolCall, ToolResult } from "../foundation/index.ts";
import type { AgentContext } from "./agent-context.ts";

type MaybePartial<T> = Partial<T> | void | Promise<Partial<T> | void>;

/**
 * Hooks fire in array order. Each hook may return a partial update that is
 * shallow-merged back into the target, or void for no change.
 */
export interface Middleware {
  beforeAgentRun?(ctx: AgentContext): MaybePartial<AgentContext>;
  afterAgentRun?(ctx: AgentContext): MaybePartial<AgentContext>;
  beforeAgentStep?(ctx: AgentContext): MaybePartial<AgentContext>;
  afterAgentStep?(ctx: AgentContext): MaybePartial<AgentContext>;
  beforeModel?(ctx: AgentContext): MaybePartial<AgentContext>;
  beforeToolUse?(ctx: AgentContext, call: ToolCall): MaybePartial<ToolCall>;
  afterToolUse?(
    ctx: AgentContext,
    call: ToolCall,
    result: ToolResult,
  ): MaybePartial<ToolResult>;
}
