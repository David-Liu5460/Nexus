import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

import { defineTool, type Tool, type ToolContext } from "../../foundation/index.ts";

/** Resolve a possibly-relative path against the tool's cwd. */
function resolvePath(p: string, ctx: ToolContext): string {
  return isAbsolute(p) ? p : resolve(ctx.cwd, p);
}

export const readFileTool: Tool = defineTool({
  name: "read_file",
  description: "Read the full text content of a file.",
  parameters: {
    type: "object",
    properties: { path: { type: "string", description: "File path" } },
    required: ["path"],
  },
  execute: async (input: { path: string }, ctx) => {
    try {
      const content = await readFile(resolvePath(input.path, ctx), "utf8");
      return { ok: true, content };
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "read_failed" };
    }
  },
});

export const writeFileTool: Tool = defineTool({
  name: "write_file",
  description: "Write text content to a file, creating or overwriting it.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string" },
      content: { type: "string" },
    },
    required: ["path", "content"],
  },
  execute: async (input: { path: string; content: string }, ctx) => {
    try {
      await writeFile(resolvePath(input.path, ctx), input.content, "utf8");
      return { ok: true, content: `Wrote ${input.content.length} bytes to ${input.path}` };
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "write_failed" };
    }
  },
});

export const strReplaceTool: Tool = defineTool({
  name: "str_replace",
  description:
    "Replace an exact, unique occurrence of old_str with new_str in a file.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string" },
      old_str: { type: "string" },
      new_str: { type: "string" },
    },
    required: ["path", "old_str", "new_str"],
  },
  execute: async (
    input: { path: string; old_str: string; new_str: string },
    ctx,
  ) => {
    const full = resolvePath(input.path, ctx);
    let content: string;
    try {
      content = await readFile(full, "utf8");
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "read_failed" };
    }
    const count = occurrences(content, input.old_str);
    if (count === 0) {
      return { ok: false, error: "old_str not found", code: "no_match" };
    }
    if (count > 1) {
      return {
        ok: false,
        error: `old_str is not unique (${count} matches)`,
        code: "not_unique",
      };
    }
    const next = content.replace(input.old_str, input.new_str);
    try {
      await writeFile(full, next, "utf8");
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "write_failed" };
    }
    return { ok: true, content: `Replaced 1 occurrence in ${input.path}` };
  },
});

export const mkdirTool: Tool = defineTool({
  name: "mkdir",
  description: "Create a directory, including parents.",
  parameters: {
    type: "object",
    properties: { path: { type: "string" } },
    required: ["path"],
  },
  execute: async (input: { path: string }, ctx) => {
    try {
      await mkdir(resolvePath(input.path, ctx), { recursive: true });
      return { ok: true, content: `Created ${input.path}` };
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "mkdir_failed" };
    }
  },
});

export const movePathTool: Tool = defineTool({
  name: "move_path",
  description: "Move or rename a file or directory.",
  parameters: {
    type: "object",
    properties: { from: { type: "string" }, to: { type: "string" } },
    required: ["from", "to"],
  },
  execute: async (input: { from: string; to: string }, ctx) => {
    try {
      await rename(resolvePath(input.from, ctx), resolvePath(input.to, ctx));
      return { ok: true, content: `Moved ${input.from} -> ${input.to}` };
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "move_failed" };
    }
  },
});

export const fileInfoTool: Tool = defineTool({
  name: "file_info",
  description: "Get metadata (type, size, mtime) for a path.",
  parameters: {
    type: "object",
    properties: { path: { type: "string" } },
    required: ["path"],
  },
  execute: async (input: { path: string }, ctx) => {
    try {
      const s = await stat(resolvePath(input.path, ctx));
      const kind = s.isDirectory() ? "directory" : s.isFile() ? "file" : "other";
      return {
        ok: true,
        content: JSON.stringify({
          kind,
          size: s.size,
          mtime: s.mtime.toISOString(),
        }),
      };
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "stat_failed" };
    }
  },
});

function occurrences(haystack: string, needle: string): number {
  if (needle === "") return 0;
  let count = 0;
  let i = 0;
  while ((i = haystack.indexOf(needle, i)) !== -1) {
    count += 1;
    i += needle.length;
  }
  return count;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
