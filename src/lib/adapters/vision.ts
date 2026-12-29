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

export interface VisionEnv {
  GEMINI_API_KEY?: string;
  GEMINI_GRADING_MODEL?: string;
  GEMINI_APPEAL_MODEL?: string;
}

export function createVisionAdapter(
  env: VisionEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_GRADING_MODEL: process.env.GEMINI_GRADING_MODEL,
    GEMINI_APPEAL_MODEL: process.env.GEMINI_APPEAL_MODEL,
  },
): VisionAdapter {
  const hasLiveConfig = Boolean(env.GEMINI_API_KEY);

  if (hasLiveConfig) {
    return {
      mode: "live",
      async gradeProof() {
        throw new Error(
          "Live Gemini grading is implemented in Lane B (#7); unset GEMINI_API_KEY for mock mode.",
        );
      },
      async reviewAppeal() {
        throw new Error(
          "Live Gemini Helium appeal review is implemented in Lane B (#8); unset GEMINI_API_KEY for mock mode.",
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
