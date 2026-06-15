import { defineTool, type Tool } from "../../foundation/index.ts";

export const bashTool: Tool = defineTool({
  name: "bash",
  description:
    "Run a shell command in the working directory and return combined stdout/stderr.",
  parameters: {
    type: "object",
    properties: {
      command: { type: "string", description: "The shell command to run" },
    },
    required: ["command"],
  },
  execute: async (input: { command: string }, ctx) => {
    try {
      const proc = Bun.spawn(["bash", "-lc", input.command], {
        cwd: ctx.cwd,
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ]);
      const code = await proc.exited;
      const out = [stdout, stderr].filter(Boolean).join("\n").trim();
      if (code !== 0) {
        return { ok: false, error: out || `exited with code ${code}`, code: `exit_${code}` };
      }
      return { ok: true, content: out || "(no output)" };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        code: "spawn_failed",
      };
    }
  },
});
