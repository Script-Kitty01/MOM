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
  const apiKey = env.MOSS_API_KEY?.trim();
  const rawBaseUrl = env.MOSS_BASE_URL?.trim();
  const hasLiveConfig = Boolean(apiKey && rawBaseUrl);

  if (hasLiveConfig) {
    const endpointUrl = normalizeMossChatCompletionsUrl(rawBaseUrl!);
    const model = env.MOSS_MODEL?.trim() || DEFAULT_MOSS_MODEL;
    return {
      mode: "live",
      async *streamPushback(input) {
        const recalledExcuses = formatRecalledExcuses(input.patternLedger);
        const response = await fetch(endpointUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            stream: true,
            reasoning_effort: "low",
            messages: [
              {
                role: "system",
                content:
                  "You are MOM Fast Brain. Give brief, firm pushback grounded in Pattern Ledger excuses and propose a concrete next action (such as submitting live camera proof). You cannot change the countdown clock or modify the Active Rules Shelf.",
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

        const parseSseLine = (rawLine: string): string | null => {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) return null;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") return null;
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            if (!parsed.choices || parsed.choices.length === 0) return null;
            return parsed.choices[0]?.delta?.content || null;
          } catch {
            return null;
          }
        };

        const decoder = new TextDecoder();
        const reader = response.body.getReader();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            buffer += decoder.decode();
            if (buffer.trim().length > 0) {
              const content = parseSseLine(buffer);
              if (content) yield content;
            }
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const rawLine of lines) {
            const content = parseSseLine(rawLine);
            if (content) yield content;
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
