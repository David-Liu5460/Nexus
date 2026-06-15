export interface Skill {
  name: string;
  description: string;
  /** Absolute path to the SKILL.md file, for on-demand full-content loading. */
  path: string;
}

export interface SkillFrontmatter {
  name?: string;
  description?: string;
}

/**
 * Parse the YAML frontmatter block at the top of a SKILL.md file.
 * Only the flat `name` and `description` keys are needed; this is a minimal
 * parser that handles the common cases (plain scalars, quoted strings,
 * and folded multi-line `description:` values) without a YAML dependency.
 */
export function parseFrontmatter(raw: string): SkillFrontmatter {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};

  const body = match[1] ?? "";
  const lines = body.split(/\r?\n/);
  const result: SkillFrontmatter = {};

  let currentKey: keyof SkillFrontmatter | null = null;
  const buffer: string[] = [];

  const flush = () => {
    if (currentKey && buffer.length > 0) {
      result[currentKey] = unquote(buffer.join(" ").trim());
    }
    buffer.length = 0;
  };

  for (const line of lines) {
    const kv = line.match(/^(\w[\w-]*):\s*(.*)$/);
    if (kv) {
      flush();
      const key = kv[1];
      const value = kv[2] ?? "";
      if (key === "name" || key === "description") {
        currentKey = key;
        if (value !== "" && value !== "|" && value !== ">") {
          result[currentKey] = unquote(value.trim());
          currentKey = null;
        }
      } else {
        currentKey = null;
      }
      continue;
    }
    // Continuation line for a folded/multi-line value.
    if (currentKey && line.trim() !== "") {
      buffer.push(line.trim());
    }
  }
  flush();

  return result;
}

function unquote(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}
