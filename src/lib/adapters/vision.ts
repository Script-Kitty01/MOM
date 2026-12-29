export interface GradeProofInput {
  imageBytes: Uint8Array;
  mimeType: string;
  gesturePrompt: string;
  taskTitle: string;
  rubricCriteria: string[];
}

export interface GradeProofResult {
  score: number;
  gestureMatched: boolean;
  summary: string;
  mode: "live" | "mock";
}

export interface AppealReviewInput {
  imageBytes: Uint8Array;
  mimeType: string;
  gesturePrompt: string;
  taskTitle: string;
  priorSummary: string;
}

export interface AppealReviewResult {
  overturned: boolean;
  summary: string;
  mode: "live" | "mock";
}

export interface VisionAdapter {
  mode: "live" | "mock";
  gradeProof(input: GradeProofInput): Promise<GradeProofResult>;
  reviewAppeal(input: AppealReviewInput): Promise<AppealReviewResult>;
}

export const DEFAULT_MODEL_PROVIDER = "google";
export const DEFAULT_LLM_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_LLM_APPEAL_MODEL = "gemini-helium";

export interface VisionEnv {
  MODEL_PROVIDER?: string;
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  LLM_APPEAL_MODEL?: string;
}

export function createVisionAdapter(
  env: VisionEnv = {
    MODEL_PROVIDER: process.env.MODEL_PROVIDER,
    LLM_API_KEY: process.env.LLM_API_KEY,
    LLM_BASE_URL: process.env.LLM_BASE_URL,
    LLM_MODEL: process.env.LLM_MODEL,
    LLM_APPEAL_MODEL: process.env.LLM_APPEAL_MODEL,
  },
): VisionAdapter {
  const apiKey = env.LLM_API_KEY?.trim();
  const provider = env.MODEL_PROVIDER?.trim() || DEFAULT_MODEL_PROVIDER;
  const gradingModel = env.LLM_MODEL?.trim() || DEFAULT_LLM_MODEL;
  const appealModel = env.LLM_APPEAL_MODEL?.trim() || env.LLM_MODEL?.trim() || DEFAULT_LLM_APPEAL_MODEL;
  const hasLiveConfig = Boolean(apiKey);

  if (hasLiveConfig) {
    return {
      mode: "live",
      async gradeProof() {
        throw new Error(
          `Live vision grading (${provider}/${gradingModel}) is implemented in Lane B (#7); unset LLM_API_KEY for mock mode.`,
        );
      },
      async reviewAppeal() {
        throw new Error(
          `Live appeal review (${provider}/${appealModel}) is implemented in Lane B (#8); unset LLM_API_KEY for mock mode.`,
        );
      },
    };
  }

  return {
    mode: "mock",
    async gradeProof(input) {
      return {
        score: 0.86,
        gestureMatched: true,
        summary: `Mock Proof Check passed "${input.taskTitle}" with gesture "${input.gesturePrompt}".`,
        mode: "mock",
      };
    },
    async reviewAppeal(input) {
      return {
        overturned: false,
        summary: `Mock Appeal Review upheld prior decision for "${input.taskTitle}": ${input.priorSummary}`,
        mode: "mock",
      };
    },
  };
}
