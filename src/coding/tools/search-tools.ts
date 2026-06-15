import { readdir } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";

import { defineTool, type Tool, type ToolContext } from "../../foundation/index.ts";

function resolvePath(p: string, ctx: ToolContext): string {
  return isAbsolute(p) ? p : resolve(ctx.cwd, p);
}

const IGNORED = new Set(["node_modules", ".git", "dist", ".bun-tool"]);

export const listFilesTool: Tool = defineTool({
  name: "list_files",
  description: "List the immediate entries of a directory (non-recursive).",
  parameters: {
    type: "object",
    properties: { path: { type: "string", description: "Directory, default cwd" } },
    required: [],
  },
  execute: async (input: { path?: string }, ctx) => {
    const dir = resolvePath(input.path ?? ".", ctx);
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      const lines = entries
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
        .sort();
      return { ok: true, content: lines.join("\n") };
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "list_failed" };
    }
  },
});

export const globSearchTool: Tool = defineTool({
  name: "glob_search",
  description:
    "Find files matching a glob pattern (e.g. **/*.ts) under the working directory.",
  parameters: {
    type: "object",
    properties: {
      pattern: { type: "string" },
      path: { type: "string", description: "Base dir, default cwd" },
    },
    required: ["pattern"],
  },
  execute: async (input: { pattern: string; path?: string }, ctx) => {
    const base = resolvePath(input.path ?? ".", ctx);
    try {
      const all = await walk(base);
      const re = globToRegExp(input.pattern);
      const matched = all
        .map((p) => relative(base, p))
        .filter((rel) => re.test(rel))
        .sort();
      return { ok: true, content: matched.join("\n") };
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "glob_failed" };
    }
  },
});

export const grepSearchTool: Tool = defineTool({
  name: "grep_search",
  description: "Search file contents for a regular expression under a directory.",
  parameters: {
    type: "object",
    properties: {
      pattern: { type: "string" },
      path: { type: "string", description: "Base dir, default cwd" },
    },
    required: ["pattern"],
  },
  execute: async (input: { pattern: string; path?: string }, ctx) => {
    const base = resolvePath(input.path ?? ".", ctx);
    let re: RegExp;
    try {
      re = new RegExp(input.pattern);
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "bad_pattern" };
    }
    try {
      const files = await walk(base);
      const hits: string[] = [];
      for (const file of files) {
        let text: string;
        try {
          text = await Bun.file(file).text();
        } catch {
          continue;
        }
        const lines = text.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (re.test(lines[i]!)) {
            hits.push(`${relative(base, file)}:${i + 1}:${lines[i]!.trim()}`);
            if (hits.length >= 200) break;
          }
        }
        if (hits.length >= 200) break;
      }
      return { ok: true, content: hits.join("\n") };
    } catch (err) {
      return { ok: false, error: errMsg(err), code: "grep_failed" };
    }
  },
});

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (IGNORED.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      out.push(...(await walk(full)));
    } else if (e.isFile()) {
      out.push(full);
    }
  }
  return out;
}

/** Convert a glob pattern into a RegExp anchored to the full relative path. */
export function globToRegExp(pattern: string): RegExp {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        // ** matches across path separators
        re += ".*";
        i += 1;
        if (pattern[i + 1] === "/") i += 1;
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else if (".+^${}()|[]\\".includes(c)) {
      re += `\\${c}`;
    } else {
      re += c;
    }
  }
  return new RegExp(`^${re}$`);
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
