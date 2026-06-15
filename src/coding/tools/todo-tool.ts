import { defineTool, type Tool } from "../../foundation/index.ts";

export interface TodoItem {
  id: number;
  subject: string;
  status: "pending" | "in_progress" | "completed";
}

/**
 * Create a stateful todo tool. State lives in the closure, so each agent
 * instance gets its own list.
 */
export function createTodoTool(): Tool {
  const items: TodoItem[] = [];
  let nextId = 1;

  return defineTool({
    name: "todo",
    description:
      "Track multi-step work. Actions: add {subject}, update {id, status}, list.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["add", "update", "list"] },
        subject: { type: "string" },
        id: { type: "number" },
        status: {
          type: "string",
          enum: ["pending", "in_progress", "completed"],
        },
      },
      required: ["action"],
    },
    execute: async (input: {
      action: "add" | "update" | "list";
      subject?: string;
      id?: number;
      status?: TodoItem["status"];
    }) => {
      switch (input.action) {
        case "add": {
          if (!input.subject) {
            return { ok: false, error: "subject required", code: "bad_input" };
          }
          const item: TodoItem = {
            id: nextId++,
            subject: input.subject,
            status: "pending",
          };
          items.push(item);
          return { ok: true, content: render(items) };
        }
        case "update": {
          const item = items.find((t) => t.id === input.id);
          if (!item) {
            return { ok: false, error: `no todo #${input.id}`, code: "not_found" };
          }
          if (input.status) item.status = input.status;
          return { ok: true, content: render(items) };
        }
        case "list":
          return { ok: true, content: render(items) };
        default:
          return { ok: false, error: "unknown action", code: "bad_input" };
      }
    },
  });
}

function render(items: TodoItem[]): string {
  if (items.length === 0) return "(no todos)";
  const mark = { pending: "[ ]", in_progress: "[~]", completed: "[x]" } as const;
  return items.map((t) => `${mark[t.status]} #${t.id} ${t.subject}`).join("\n");
}
