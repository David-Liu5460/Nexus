import type { ModelRequest, ModelStreamChunk } from "./types.ts";

export interface ModelProvider {
  /** Returns normalized streaming chunks for one model turn. */
  stream(req: ModelRequest): AsyncIterable<ModelStreamChunk>;
}
