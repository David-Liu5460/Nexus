import { Agent } from "../agent/index.ts";
import {
  Model,
  defineTool,
  userText,
  type Message,
  type Tool,
} from "../foundation/index.ts";
import { ArkModelProvider } from "../community/ark/index.ts";

const DEFAULT_PROMPT =
  "你是一个有帮助的助理。需要实时天气时调用 get_weather 工具；拿到工具结果后用自然语言回答用户。";

function defaultTools(): Tool[] {
  const getWeather = defineTool({
    name: "get_weather",
    description: "查询某个城市的当前天气",
    parameters: {
      type: "object",
      properties: { city: { type: "string", description: "城市名" } },
      required: ["city"],
    },
    execute: async (input: { city: string }) => ({
      ok: true as const,
      content: `${input.city}：晴，26°C，东南风 2 级`,
    }),
  });
  return [getWeather];
}

export interface ConversationRunner {
  send(text: string): AsyncGenerator<Message>;
  history(): readonly Message[];
  reset(): void;
}

export function createRunner(opts?: {
  apiKey?: string;
  model?: string;
  prompt?: string;
  tools?: Tool[];
}): ConversationRunner {
  const apiKey = opts?.apiKey ?? process.env.ARK_API_KEY;
  if (!apiKey) throw new Error("Missing ARK_API_KEY environment variable.");

  const provider = new ArkModelProvider({ apiKey });
  const model = new Model(opts?.model ?? "doubao-seed-2-0-pro-260215", provider, {
    thinking: { type: "enabled" },
  });
  const prompt = opts?.prompt ?? DEFAULT_PROMPT;
  const tools = opts?.tools ?? defaultTools();

  let history: Message[] = [];

  return {
    async *send(text: string) {
      const message = userText(text);
      const agent = new Agent({ model, prompt, tools, messages: [...history] });
      const produced: Message[] = [];
      for await (const m of agent.stream(message)) {
        produced.push(m);
        yield m;
      }
      history = [...history, message, ...produced];
    },
    history: () => history,
    reset: () => {
      history = [];
    },
  };
}
