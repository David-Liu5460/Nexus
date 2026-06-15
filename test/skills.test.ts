import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  parseFrontmatter,
  scanSkills,
  renderSkillSystem,
  skillsMiddleware,
} from "../src/agent/index.ts";
import type { AgentContext } from "../src/agent/index.ts";

describe("parseFrontmatter", () => {
  test("parses plain name and description", () => {
    const fm = parseFrontmatter("---\nname: foo\ndescription: does foo things\n---\nbody");
    expect(fm).toEqual({ name: "foo", description: "does foo things" });
  });

  test("strips surrounding quotes", () => {
    const fm = parseFrontmatter(`---\nname: "bar"\ndescription: 'a thing'\n---`);
    expect(fm).toEqual({ name: "bar", description: "a thing" });
  });

  test("handles folded multi-line description", () => {
    const raw = "---\nname: baz\ndescription: |\n  line one\n  line two\n---";
    const fm = parseFrontmatter(raw);
    expect(fm.name).toBe("baz");
    expect(fm.description).toBe("line one line two");
  });

  test("returns empty object when no frontmatter", () => {
    expect(parseFrontmatter("# just markdown")).toEqual({});
  });
});

describe("renderSkillSystem", () => {
  test("empty list renders nothing", () => {
    expect(renderSkillSystem([])).toBe("");
  });

  test("includes each skill name, description and path", () => {
    const block = renderSkillSystem([
      { name: "a", description: "does A", path: "/s/a/SKILL.md" },
    ]);
    expect(block).toContain("<skill_system>");
    expect(block).toContain('name="a"');
    expect(block).toContain("does A");
    expect(block).toContain("/s/a/SKILL.md");
  });
});

describe("scanSkills", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "skills-"));
    await mkdir(join(dir, "alpha"));
    await writeFile(
      join(dir, "alpha", "SKILL.md"),
      "---\nname: alpha\ndescription: alpha skill\n---\n# Alpha",
    );
    // A directory missing required frontmatter is skipped.
    await mkdir(join(dir, "broken"));
    await writeFile(join(dir, "broken", "SKILL.md"), "no frontmatter here");
    // A directory without SKILL.md is skipped.
    await mkdir(join(dir, "empty"));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("discovers only well-formed skills", async () => {
    const skills = await scanSkills(dir);
    expect(skills).toHaveLength(1);
    expect(skills[0]!.name).toBe("alpha");
    expect(skills[0]!.description).toBe("alpha skill");
    expect(skills[0]!.path).toContain("alpha/SKILL.md");
  });

  test("missing directory returns empty list", async () => {
    expect(await scanSkills(join(dir, "does-not-exist"))).toEqual([]);
  });
});

describe("skillsMiddleware", () => {
  function ctx(overrides: Partial<AgentContext> = {}): AgentContext {
    return {
      model: {} as AgentContext["model"],
      messages: [],
      tools: [],
      prompt: "base",
      cwd: ".",
      step: 0,
      stop: false,
      signal: new AbortController().signal,
      ...overrides,
    };
  }

  test("beforeModel injects the skill_system block once", () => {
    const mw = skillsMiddleware({ skillsDir: "unused" });
    const c = ctx({ skills: [{ name: "x", description: "d", path: "p" }] });

    const first = mw.beforeModel!(c) as Partial<AgentContext> | void;
    expect(first && first.prompt).toContain("<skill_system>");

    // Idempotent: once the block is present, no further injection.
    const injected = ctx({
      skills: c.skills,
      prompt: (first as { prompt: string }).prompt,
    });
    const second = mw.beforeModel!(injected);
    expect(second).toBeUndefined();
  });

  test("beforeModel is a no-op when no skills", () => {
    const mw = skillsMiddleware({ skillsDir: "unused" });
    expect(mw.beforeModel!(ctx({ skills: [] }))).toBeUndefined();
  });
});
