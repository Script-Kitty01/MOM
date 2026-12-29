import type { PatternLedgerEntry } from "@/lib/rulebook";

export const DEFAULT_MOSS_MODEL = "nex-n2.6";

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
  MOSS_MODEL?: string;
}

function normalizeMossChatCompletionsUrl(rawBaseUrl: string): string {
  const trimmed = rawBaseUrl.replace(/\/+$/, "");
  const origin = trimmed.endsWith("/v1") ? trimmed.slice(0, -3) : trimmed;
  return `${origin}/v1/chat/completions`;
}

function formatRecalledExcuses(patternLedger: PatternLedgerEntry[]): string {
  const excuses = patternLedger.filter((entry) => entry.kind === "EXCUSE");
  if (excuses.length === 0) {
    return "None recorded yet.";
  }
  return excuses.map((entry) => `- ${entry.text}`).join("\n");
}

export function createFastBrainAdapter(
  env: FastBrainEnv = {
    MOSS_API_KEY: process.env.MOSS_API_KEY,
    MOSS_BASE_URL: process.env.MOSS_BASE_URL,
    MOSS_MODEL: process.env.MOSS_MODEL,
  },
): FastBrainAdapter {
  const hasLiveConfig = Boolean(env.MOSS_API_KEY && env.MOSS_BASE_URL);

  if (hasLiveConfig) {
    const endpointUrl = normalizeMossChatCompletionsUrl(env.MOSS_BASE_URL!);
    const model = env.MOSS_MODEL || DEFAULT_MOSS_MODEL;
    return {
      mode: "live",
      async *streamPushback(input) {
        const recalledExcuses = formatRecalledExcuses(input.patternLedger);
        const response = await fetch(endpointUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${env.MOSS_API_KEY}`,
          },
          body: JSON.stringify({
            model,
            stream: true,
            reasoning_effort: "low",
            messages: [
              {
                role: "system",
                content:
                  "You are MOM Fast Brain. Give brief, firm pushback grounded in Pattern Ledger excuses. You cannot change the countdown clock or modify the Active Rules Shelf.",
              },
              {
                role: "user",
                content: [
                  `Task: ${input.taskTitle}`,
                  `Past excuses from Pattern Ledger:\n${recalledExcuses}`,
                  `User message: ${input.message}`,
                ].join("\n\n"),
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
              if (!parsed.choices || parsed.choices.length === 0) continue;
              const content = parsed.choices[0]?.delta?.content;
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
