import React, { useCallback, useRef, useState } from "react";
import { Box, Static, Text, useApp, useInput } from "ink";
import type { Message } from "../foundation/index.ts";
import type { ConversationRunner } from "./agent-runner.ts";
import { MessageView, type Entry } from "./message-view.tsx";

type Status = "idle" | "thinking";

export function App({ runner }: { runner: ConversationRunner }) {
  const { exit } = useApp();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const nextId = useRef(0);

  const push = useCallback((message: Message) => {
    setEntries((prev) => [...prev, { id: nextId.current++, message }]);
  }, []);

  const submit = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      if (trimmed === "/exit" || trimmed === "/quit") {
        exit();
        return;
      }
      if (trimmed === "/reset") {
        runner.reset();
        setEntries([]);
        return;
      }

      setError(null);
      push({ role: "user", content: [{ type: "text", text: trimmed }] });
      setStatus("thinking");
      try {
        for await (const message of runner.send(trimmed)) {
          push(message);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setStatus("idle");
      }
    },
    [exit, push, runner],
  );

  useInput((input, key) => {
    if (key.ctrl && input === "c") {
      exit();
      return;
    }
    if (status === "thinking") return;

    if (key.return) {
      const text = draft;
      setDraft("");
      void submit(text);
      return;
    }
    if (key.backspace || key.delete) {
      setDraft((d) => d.slice(0, -1));
      return;
    }
    if (input && !key.ctrl && !key.meta) {
      setDraft((d) => d + input);
    }
  });

  return (
    <Box flexDirection="column">
      <Static items={entries}>
        {(entry) => <MessageView key={entry.id} message={entry.message} />}
      </Static>

      {status === "thinking" && (
        <Text color="magenta">⠋ 思考中…</Text>
      )}
      {error && <Text color="red">⚠ {error}</Text>}

      <Box marginTop={1}>
        <Text color="cyan">{"> "}</Text>
        <Text>{draft}</Text>
        <Text color="gray">{status === "idle" ? "▋" : ""}</Text>
      </Box>
      <Text dimColor>回车发送 · /reset 清空 · /exit 或 Ctrl+C 退出</Text>
    </Box>
  );
}
