import { describe, expect, test } from "bun:test";

import { Model, userText, type Message } from "../src/foundation/index.ts";
import { createCodingAgent, codingTools, buildCodingPrompt } from "../src/coding/index.ts";
import { MockModelProvider, textTurn, toolTurn } from "./mock-model-provider.ts";

describe("buildCodingPrompt", () => {
  test("embeds the working directory and tool guidance", () => {
    const prompt = buildCodingPrompt("/work/dir");
    expect(prompt).toContain('<working_directory dir="/work/dir/" />');
    expect(prompt).toContain("<tool_usage>");
    expect(prompt).toContain("Read a file before editing it.");
  });
});

describe("codingTools", () => {
  test("includes the documented default tool set", () => {
    const names = codingTools().map((t) => t.schema.name).sort();
    expect(names).toEqual(
      [
        "bash",
        "file_info",
        "glob_search",
        "grep_search",
        "list_files",
        "mkdir",
        "move_path",
        "read_file",
        "str_replace",
        "todo",
        "write_file",
      ].sort(),
    );
  });
});

describe("createCodingAgent", () => {
  test("returns an Agent that runs the ReAct loop with a coding tool", async () => {
    // Model first calls list_files, then answers.
    const provider = new MockModelProvider([
      toolTurn([{ id: "c1", name: "list_files", input: {} }]),
      textTurn("done"),
    ]);
    const model = new Model("mock", provider);
    const agent = createCodingAgent({ model, cwd: process.cwd(), skillsDir: "skills" });

    const messages: Message[] = await agent.run(userText("列出文件"));
    const roles = messages.map((m) => m.role);
    expect(roles).toEqual(["assistant", "tool", "assistant"]);

    const toolPart = messages[1]!.content[0]!;
    expect(toolPart.type).toBe("tool_result");
    if (toolPart.type === "tool_result") {
      expect(toolPart.result.ok).toBe(true);
    }
  });

  test("merges extra tools", async () => {
    const provider = new MockModelProvider([textTurn("hi")]);
    const model = new Model("mock", provider);
    const agent = createCodingAgent({
      model,
      extraTools: [
        {
          schema: { name: "custom", description: "c", parameters: {} },
          execute: async () => ({ ok: true, content: "x" }),
        },
      ],
    });
    // Smoke: agent constructs and runs without error.
    const messages = await agent.run(userText("hi"));
    expect(messages).toHaveLength(1);
  });
});
