import { Agent } from "../src/agent/index.ts";
import { Model, defineTool, userText } from "../src/foundation/index.ts";
import { ArkModelProvider } from "../src/community/ark/index.ts";

const apiKey = process.env.ARK_API_KEY;
if (!apiKey) {
  console.error("Missing ARK_API_KEY environment variable.");
  process.exit(1);
}

const provider = new ArkModelProvider({ apiKey });
const model = new Model("doubao-seed-2-0-pro-260215", provider, {
  thinking: { type: "enabled" },
});

const getWeather = defineTool({
  name: "get_weather",
  description: "查询某个城市的当前天气",
  parameters: {
    type: "object",
    properties: { city: { type: "string", description: "城市名" } },
    required: ["city"],
  },
  execute: async (input: { city: string }) => {
    // 假数据，仅用于演示 ReAct 的工具回路
    return { ok: true, content: `${input.city}：晴，26°C，东南风 2 级` };
  },
});

const agent = new Agent({
  model,
  prompt:
    "你是一个助理。需要实时天气时调用 get_weather 工具；拿到结果后用一句话回答用户。",
  tools: [getWeather],
});

const question = process.argv[2] ?? "北京现在天气怎么样？适合出门吗？";
console.info(`\n用户: ${question}\n`);

for await (const message of agent.stream(userText(question))) {
  for (const part of message.content) {
    if (part.type === "thinking") {
      console.info("💡 [thinking]", part.thinking.trim().slice(0, 120), "...");
    } else if (part.type === "text") {
      console.info("🤖", part.text);
    } else if (part.type === "tool_use") {
      console.info("🔧 调用工具", part.name, JSON.stringify(part.input));
    } else if (part.type === "tool_result") {
      const r = part.result;
      console.info("📦 工具结果", r.ok ? r.content : `错误: ${r.error}`);
    }
  }
}

console.info("\n[done]");
