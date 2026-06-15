import type { Message, Model, Tool } from "../foundation/index.ts";
import type { Skill } from "./skills/skill.ts";

export interface AgentContext {
  readonly model: Model;
  /** The single source of truth for conversation context; grows each step. */
  messages: Message[];
  tools: Tool[];
  prompt: string;
  cwd: string;
  step: number;
  /** Set to true by a hook or the loop to stop after the current step. */
  stop: boolean;
  signal: AbortSignal;
  /** Skills discovered by the Skills middleware, if mounted. */
  skills?: Skill[];
}
