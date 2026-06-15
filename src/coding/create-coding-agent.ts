import { Agent } from "../agent/index.ts";
import { skillsMiddleware } from "../agent/index.ts";
import type { Middleware } from "../agent/index.ts";
import type { Model, Tool } from "../foundation/index.ts";
import { buildCodingPrompt } from "./prompt.ts";
import { codingTools } from "./tools/index.ts";

export interface CreateCodingAgentOptions {
  model: Model;
  cwd?: string;
  skillsDir?: string;
  extraTools?: Tool[];
  extraMiddlewares?: Middleware[];
}

export function createCodingAgent(opts: CreateCodingAgentOptions): Agent {
  const cwd = opts.cwd ?? process.cwd();
  return new Agent({
    model: opts.model,
    prompt: buildCodingPrompt(cwd),
    tools: [...codingTools(), ...(opts.extraTools ?? [])],
    middlewares: [
      skillsMiddleware({ skillsDir: opts.skillsDir ?? "./skills" }),
      ...(opts.extraMiddlewares ?? []),
    ],
    cwd,
  });
}
