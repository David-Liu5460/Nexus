import type { ModelProvider } from "./model-provider.ts";
import type { ModelConfig, ModelRequest, ModelStreamChunk } from "./types.ts";

export class Model {
  constructor(
    public readonly name: string,
    private readonly provider: ModelProvider,
    public readonly config: ModelConfig = {},
  ) {}

  stream(
    input: Omit<ModelRequest, "model" | "config">,
  ): AsyncIterable<ModelStreamChunk> {
    return this.provider.stream({
      ...input,
      model: this.name,
      config: this.config,
    });
  }
}
