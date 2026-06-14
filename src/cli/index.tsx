import { render, Box, Text } from "ink";
import { createRunner } from "./agent-runner.ts";
import { App } from "./app.tsx";

function main() {
  if (!process.stdin.isTTY) {
    console.error(
      "Helixent TUI 需要在交互式终端中运行（raw-mode stdin）。\n" +
        "请直接在终端执行: bun run cli",
    );
    process.exit(1);
  }

  let runner;
  try {
    runner = createRunner();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  render(
    <Box flexDirection="column">
      <Box borderStyle="round" borderColor="green" paddingX={1} marginBottom={1}>
        <Text bold color="green">
          Nexus
        </Text>
        <Text dimColor> · Doubao ReAct Agent · 持续对话与调试</Text>
      </Box>
      <App runner={runner} />
    </Box>,
  );
}

main();
