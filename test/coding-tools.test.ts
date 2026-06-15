import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, readFile, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ToolContext } from "../src/foundation/index.ts";
import {
  readFileTool,
  writeFileTool,
  strReplaceTool,
  mkdirTool,
  movePathTool,
  fileInfoTool,
  listFilesTool,
  globSearchTool,
  grepSearchTool,
  createTodoTool,
  globToRegExp,
} from "../src/coding/tools/index.ts";

let dir: string;
function ctx(): ToolContext {
  return { cwd: dir, signal: new AbortController().signal };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "coding-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("write_file / read_file", () => {
  test("round-trips content", async () => {
    const w = await writeFileTool.execute({ path: "a.txt", content: "hello" }, ctx());
    expect(w.ok).toBe(true);
    const r = await readFileTool.execute({ path: "a.txt" }, ctx());
    expect(r.ok && r.content).toBe("hello");
  });

  test("read of missing file returns error result", async () => {
    const r = await readFileTool.execute({ path: "nope.txt" }, ctx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("read_failed");
  });
});

describe("str_replace", () => {
  test("replaces a unique occurrence", async () => {
    await writeFileTool.execute({ path: "f.txt", content: "foo bar baz" }, ctx());
    const res = await strReplaceTool.execute(
      { path: "f.txt", old_str: "bar", new_str: "QUX" },
      ctx(),
    );
    expect(res.ok).toBe(true);
    expect(await readFile(join(dir, "f.txt"), "utf8")).toBe("foo QUX baz");
  });

  test("rejects when old_str not found", async () => {
    await writeFileTool.execute({ path: "f.txt", content: "abc" }, ctx());
    const res = await strReplaceTool.execute(
      { path: "f.txt", old_str: "zzz", new_str: "x" },
      ctx(),
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("no_match");
  });

  test("rejects when old_str is not unique", async () => {
    await writeFileTool.execute({ path: "f.txt", content: "x x x" }, ctx());
    const res = await strReplaceTool.execute(
      { path: "f.txt", old_str: "x", new_str: "y" },
      ctx(),
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_unique");
  });
});

describe("mkdir / move_path / file_info", () => {
  test("mkdir creates nested dirs", async () => {
    const res = await mkdirTool.execute({ path: "a/b/c" }, ctx());
    expect(res.ok).toBe(true);
    const info = await fileInfoTool.execute({ path: "a/b/c" }, ctx());
    expect(info.ok && JSON.parse(info.content).kind).toBe("directory");
  });

  test("move_path renames a file", async () => {
    await writeFileTool.execute({ path: "old.txt", content: "data" }, ctx());
    const res = await movePathTool.execute({ from: "old.txt", to: "new.txt" }, ctx());
    expect(res.ok).toBe(true);
    const r = await readFileTool.execute({ path: "new.txt" }, ctx());
    expect(r.ok && r.content).toBe("data");
  });

  test("file_info reports size for a file", async () => {
    await writeFileTool.execute({ path: "s.txt", content: "12345" }, ctx());
    const info = await fileInfoTool.execute({ path: "s.txt" }, ctx());
    expect(info.ok).toBe(true);
    if (info.ok) {
      const parsed = JSON.parse(info.content);
      expect(parsed.kind).toBe("file");
      expect(parsed.size).toBe(5);
    }
  });
});

describe("list_files / glob_search / grep_search", () => {
  beforeEach(async () => {
    await mkdir(join(dir, "src"));
    await writeFile(join(dir, "src", "a.ts"), "export const a = 1;\n// TODO: fix");
    await writeFile(join(dir, "src", "b.ts"), "export const b = 2;");
    await writeFile(join(dir, "readme.md"), "# hi");
  });

  test("list_files shows immediate entries with dir markers", async () => {
    const res = await listFilesTool.execute({}, ctx());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.content).toContain("src/");
      expect(res.content).toContain("readme.md");
    }
  });

  test("glob_search matches **/*.ts", async () => {
    const res = await globSearchTool.execute({ pattern: "**/*.ts" }, ctx());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.content).toContain("src/a.ts");
      expect(res.content).toContain("src/b.ts");
      expect(res.content).not.toContain("readme.md");
    }
  });

  test("grep_search finds a pattern with file:line", async () => {
    const res = await grepSearchTool.execute({ pattern: "TODO" }, ctx());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.content).toContain("src/a.ts:2:");
      expect(res.content).toContain("TODO");
    }
  });

  test("grep_search rejects an invalid regex", async () => {
    const res = await grepSearchTool.execute({ pattern: "(" }, ctx());
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("bad_pattern");
  });
});

describe("globToRegExp", () => {
  test("** crosses path separators, * does not", () => {
    expect(globToRegExp("**/*.ts").test("a/b/c.ts")).toBe(true);
    expect(globToRegExp("*.ts").test("a/b.ts")).toBe(false);
    expect(globToRegExp("*.ts").test("b.ts")).toBe(true);
  });

  test("escapes regex metacharacters", () => {
    expect(globToRegExp("a.b").test("a.b")).toBe(true);
    expect(globToRegExp("a.b").test("axb")).toBe(false);
  });
});

describe("todo tool", () => {
  test("add, update, list track state", async () => {
    const todo = createTodoTool();
    const c = ctx();
    await todo.execute({ action: "add", subject: "first" }, c);
    const added = await todo.execute({ action: "add", subject: "second" }, c);
    expect(added.ok && added.content).toContain("#2 second");

    const updated = await todo.execute({ action: "update", id: 1, status: "completed" }, c);
    expect(updated.ok && updated.content).toContain("[x] #1 first");

    const missing = await todo.execute({ action: "update", id: 99, status: "completed" }, c);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe("not_found");
  });

  test("separate instances do not share state", async () => {
    const t1 = createTodoTool();
    const t2 = createTodoTool();
    await t1.execute({ action: "add", subject: "only-in-t1" }, ctx());
    const list2 = await t2.execute({ action: "list" }, ctx());
    expect(list2.ok && list2.content).toBe("(no todos)");
  });
});
