import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Middleware } from "../agent-middleware.ts";
import { parseFrontmatter, type Skill } from "./skill.ts";

export interface SkillsMiddlewareOptions {
  skillsDir: string;
}

/**
 * Scan the skills directory for `<sub-dir>/SKILL.md` files and return the
 * skills whose frontmatter declares both a name and a description.
 */
export async function scanSkills(skillsDir: string): Promise<Skill[]> {
  let dirents;
  try {
    dirents = await readdir(skillsDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const skills: Skill[] = [];
  for (const dirent of dirents) {
    if (!dirent.isDirectory()) continue;
    const path = join(skillsDir, dirent.name, "SKILL.md");
    let raw: string;
    try {
      raw = await readFile(path, "utf8");
    } catch {
      continue;
    }
    const fm = parseFrontmatter(raw);
    if (fm.name && fm.description) {
      skills.push({ name: fm.name, description: fm.description, path });
    }
  }
  return skills;
}

/** Build the `<skill_system>` block injected into the prompt. */
export function renderSkillSystem(skills: Skill[]): string {
  if (skills.length === 0) return "";
  const items = skills
    .map(
      (s) =>
        `  <skill name="${s.name}" path="${s.path}">${s.description}</skill>`,
    )
    .join("\n");
  return [
    "<skill_system>",
    "You have access to the following skills. When a user task matches a skill,",
    "load its full playbook on demand by reading the file at its `path` with read_file.",
    items,
    "</skill_system>",
  ].join("\n");
}

/**
 * Skills middleware: discovers SKILL.md playbooks at run start and injects a
 * `<skill_system>` block into the prompt before each model call.
 */
export function skillsMiddleware(opts: SkillsMiddlewareOptions): Middleware {
  return {
    async beforeAgentRun(ctx) {
      const skills = await scanSkills(opts.skillsDir);
      return { skills };
    },
    beforeModel(ctx) {
      const skills = ctx.skills ?? [];
      if (skills.length === 0) return;
      if (ctx.prompt.includes("<skill_system>")) return;
      const block = renderSkillSystem(skills);
      return { prompt: `${ctx.prompt}\n\n${block}` };
    },
  };
}
