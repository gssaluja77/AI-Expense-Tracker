import { AiChainExhaustedError, isQuotaError } from "@/lib/ai/model";

/** `busy`: wait and retry. `daily`: allowance used up. `down`: not our limits. */
export type AiErrorKind = "busy" | "daily" | "down" | "setup";

export interface AiErrorInfo {
  kind: AiErrorKind;
  error: string;
  /** When trying again makes sense. */
  retryAfterSec?: number;
}

export const AI_SETUP_ERROR: AiErrorInfo = {
  kind: "setup",
  error: "The AI assistant isn't set up yet. Everything else in TrackFlow works as usual.",
};

/** What to tell the user. Technical details belong in the server log only. */
export function describeAiError(err: unknown): AiErrorInfo {
  if (err instanceof AiChainExhaustedError && err.dailyLimit) {
    return {
      kind: "daily",
      error: "Today's free AI allowance is used up. It comes back within a day, and everything else works as usual.",
    };
  }
  if (isQuotaError(err)) {
    const wait = err instanceof AiChainExhaustedError ? err.retryAfterSec : 60;
    return {
      kind: "busy",
      error: "The free AI models are busy right now. Please try again in a moment.",
      retryAfterSec: Math.min(Math.max(wait, 5), 120),
    };
  }
  return {
    kind: "down",
    error: "The AI couldn't answer this time. Please try again.",
    retryAfterSec: 5,
  };
}
