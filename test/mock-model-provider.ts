import type {
  ModelProvider,
  ModelRequest,
  ModelStreamChunk,
} from "../src/foundation/index.ts";

/**
 * A scripted ModelProvider for tests. Each entry in `turns` is the full list
 * of chunks the model emits for one step. The provider advances one turn per
 * stream() call, so a multi-step ReAct loop walks through `turns` in order.
 */
export class MockModelProvider implements ModelProvider {
  public readonly requests: ModelRequest[] = [];
  private index = 0;

  constructor(private readonly turns: ModelStreamChunk[][]) {}

  async *stream(req: ModelRequest): AsyncIterable<ModelStreamChunk> {
    this.requests.push(req);
    const turn = this.turns[this.index] ?? [{ type: "message_stop", stopReason: "end_turn" }];
    this.index += 1;
    for (const chunk of turn) {
      yield chunk;
    }
  }
}

export function textTurn(text: string): ModelStreamChunk[] {
  return [
    { type: "text_delta", text },
    { type: "message_stop", stopReason: "end_turn" },
  ];
}

export function toolTurn(
  calls: Array<{ id: string; name: string; input: Record<string, unknown> }>,
): ModelStreamChunk[] {
  return [
    ...calls.map<ModelStreamChunk>((c) => ({
      type: "tool_use",
      id: c.id,
      name: c.name,
      input: c.input,
    })),
    { type: "message_stop", stopReason: "tool_use" },
  ];
}
