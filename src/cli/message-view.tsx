import React from "react";
import { Box, Text } from "ink";
import type { Message } from "../foundation/index.ts";

export interface Entry {
  id: number;
  message: Message;
}

function roleLabel(role: Message["role"]): { label: string; color: string } {
  switch (role) {
    case "user":
      return { label: "你", color: "cyan" };
    case "assistant":
      return { label: "助理", color: "green" };
    case "tool":
      return { label: "工具", color: "yellow" };
    case "system":
      return { label: "系统", color: "gray" };
  }
}

export function MessageView({ message }: { message: Message }) {
  const { label, color } = roleLabel(message.role);

  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold color={color}>
        {label}
      </Text>
      {message.content.map((part, i) => {
        if (part.type === "thinking") {
          return (
            <Text key={i} dimColor italic>
              💭 {part.thinking.trim()}
            </Text>
          );
        }
        if (part.type === "text") {
          return <Text key={i}>{part.text}</Text>;
        }
        if (part.type === "tool_use") {
          return (
            <Text key={i} color="yellow">
              🔧 {part.name}({JSON.stringify(part.input)})
            </Text>
          );
        }
        if (part.type === "tool_result") {
          const r = part.result;
          return (
            <Text key={i} color={r.ok ? "yellow" : "red"}>
              📦 {r.ok ? r.content : `错误[${r.code ?? ""}]: ${r.error}`}
            </Text>
          );
        }
        return null;
      })}
    </Box>
  );
}
