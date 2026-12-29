import type { PatternLedgerEntry } from "@/lib/rulebook";

export interface FastBrainInput {
  message: string;
  taskTitle: string;
  patternLedger: PatternLedgerEntry[];
}

export interface FastBrainAdapter {
  mode: "live" | "mock";
  streamPushback(input: FastBrainInput): AsyncIterable<string>;
}

export interface FastBrainEnv {
  MOSS_API_KEY?: string;
  MOSS_BASE_URL?: string;
}

export function createFastBrainAdapter(
  env: FastBrainEnv = {
    MOSS_API_KEY: process.env.MOSS_API_KEY,
    MOSS_BASE_URL: process.env.MOSS_BASE_URL,
  },
): FastBrainAdapter {
  const hasLiveConfig = Boolean(env.MOSS_API_KEY && env.MOSS_BASE_URL);

  if (hasLiveConfig) {
    const baseUrl = env.MOSS_BASE_URL!.replace(/\/+$/, "");
    return {
      mode: "live",
      async *streamPushback(input) {
        const response = await fetch(`${baseUrl}/v1/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${env.MOSS_API_KEY}`,
          },
          body: JSON.stringify({
            stream: true,
            messages: [
              {
                role: "system",
                content:
                  "You are MOM Fast Brain. Give brief, firm pushback grounded in Pattern Ledger. You cannot change the clock or Active Rules Shelf.",
              },
              {
                role: "user",
                content: `Task: ${input.taskTitle}\nMessage: ${input.message}`,
              },
            ],
          }),
        });

        if (!response.ok || !response.body) {
          throw new Error(`Moss Inference request failed with status ${response.status}`);
        }

        const decoder = new TextDecoder();
        const reader = response.body.getReader();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const content = parsed.choices?.[0]?.delta?.content;
              if (content) yield content;
            } catch {
              // Ignore malformed partial SSE frames.
            }
          }
        }
      },
    };
  }

  return {
    mode: "mock",
    async *streamPushback(input) {
      const priorExcuse = input.patternLedger.find((e) => e.kind === "EXCUSE");
      const recall = priorExcuse
        ? ` We saw a similar excuse before ("${priorExcuse.text}").`
        : "";
      const chunks = [
        `Clock is still running on "${input.taskTitle}".`,
        recall,
        " Show live camera proof to pass.",
      ];
      for (const chunk of chunks) {
        if (chunk.length > 0) {
          yield chunk;
        }
      }
    },
  };
}
