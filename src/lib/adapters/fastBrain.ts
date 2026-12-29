import type { PatternLedgerEntry } from "@/lib/rulebook";

export const DEFAULT_MOSS_INDEX_NAME = "mom-pattern-ledger";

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
  MOSS_PROJECT_ID?: string;
  MOSS_PROJECT_KEY?: string;
  MOSS_INDEX_NAME?: string;
}

export interface MossQueryDoc {
  id: string;
  text: string;
  score: number;
  metadata?: Record<string, string>;
}

export interface MossIndexClient {
  createIndex(
    name: string,
    docs: Array<{ id: string; text: string; metadata?: Record<string, string> }>,
    options?: { modelId?: string },
  ): Promise<unknown>;
  addDocs(
    name: string,
    docs: Array<{ id: string; text: string; metadata?: Record<string, string> }>,
    options?: { upsert?: boolean },
  ): Promise<unknown>;
  loadIndex(name: string): Promise<unknown>;
  query(
    name: string,
    text: string,
    options?: {
      topK?: number;
      filter?: { field: string; condition: { $eq: string } };
    },
  ): Promise<{ docs: MossQueryDoc[] }>;
}

export interface FastBrainOptions {
  createClient?: (
    projectId: string,
    projectKey: string,
  ) => Promise<MossIndexClient>;
}

function buildPushbackChunks(
  taskTitle: string,
  priorExcuseText: string | null,
): string[] {
  const recall = priorExcuseText
    ? ` We saw a similar excuse before ("${priorExcuseText}").`
    : "";
  return [
    `Clock is still running on "${taskTitle}".`,
    recall,
    " Show live camera proof to pass.",
  ].filter((chunk) => chunk.length > 0);
}

async function defaultCreateMossClient(
  projectId: string,
  projectKey: string,
): Promise<MossIndexClient> {
  const { MossClient } = await import("@moss-js/moss");
  return new MossClient(projectId, projectKey) as unknown as MossIndexClient;
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  if (code === "NOT_FOUND") return true;
  const message = (err as { message?: unknown }).message;
  return typeof message === "string" && /not\s*found|404/i.test(message);
}

export function createFastBrainAdapter(
  env: FastBrainEnv = {
    MOSS_PROJECT_ID: process.env.MOSS_PROJECT_ID,
    MOSS_PROJECT_KEY: process.env.MOSS_PROJECT_KEY,
    MOSS_INDEX_NAME: process.env.MOSS_INDEX_NAME,
  },
  options: FastBrainOptions = {},
): FastBrainAdapter {
  const projectId = env.MOSS_PROJECT_ID?.trim();
  const projectKey = env.MOSS_PROJECT_KEY?.trim();
  const indexName = env.MOSS_INDEX_NAME?.trim() || DEFAULT_MOSS_INDEX_NAME;
  const hasLiveConfig = Boolean(projectId && projectKey);

  if (hasLiveConfig) {
    const createClient = options.createClient ?? defaultCreateMossClient;
    let clientPromise: Promise<MossIndexClient> | null = null;
    const syncedExcuseIds = new Set<string>();

    const getClient = () => {
      if (!clientPromise) {
        clientPromise = createClient(projectId!, projectKey!);
      }
      return clientPromise;
    };

    return {
      mode: "live",
      async *streamPushback(input) {
        const excuses = input.patternLedger.filter((e) => e.kind === "EXCUSE");
        let matchedExcuseText: string | null = excuses[0]?.text ?? null;

        try {
          const client = await getClient();
          const newDocs = excuses
            .filter((entry) => !syncedExcuseIds.has(entry.id))
            .map((entry) => ({
              id: entry.id,
              text: entry.text,
              metadata: {
                kind: entry.kind,
                recordedAtMs: String(entry.recordedAtMs),
              },
            }));

          if (newDocs.length > 0) {
            try {
              await client.addDocs(indexName, newDocs, { upsert: true });
            } catch (err) {
              if (isNotFoundError(err)) {
                await client.createIndex(indexName, newDocs, {
                  modelId: "moss-minilm",
                });
              } else {
                throw err;
              }
            }
            for (const doc of newDocs) {
              syncedExcuseIds.add(doc.id);
            }
          }

          await client.loadIndex(indexName);
          const result = await client.query(indexName, input.message, {
            topK: 3,
            filter: { field: "kind", condition: { $eq: "EXCUSE" } },
          });
          if (result.docs.length > 0 && result.docs[0]?.text) {
            matchedExcuseText = result.docs[0].text;
          }
        } catch (err) {
          // If the cloud index has not been created yet, stay silent and use local excuses.
          if (!isNotFoundError(err)) {
            throw err;
          }
        }

        for (const chunk of buildPushbackChunks(
          input.taskTitle,
          matchedExcuseText,
        )) {
          yield chunk;
        }
      },
    };
  }

  return {
    mode: "mock",
    async *streamPushback(input) {
      const priorExcuse = input.patternLedger.find((e) => e.kind === "EXCUSE");
      for (const chunk of buildPushbackChunks(
        input.taskTitle,
        priorExcuse?.text ?? null,
      )) {
        yield chunk;
      }
    },
  };
}
