import "server-only";
import type { LanguageModelV1 } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";

/**
 * The app's LLM, as a FALLBACK CHAIN of free models.
 *
 * `getModel()` returns one `LanguageModelV1` that, on each call, tries the
 * configured models in order and moves to the next one when a model is
 * rate-limited, out of quota, unavailable, or can't handle the request
 * (e.g. no tool or image support). Chat, receipt OCR and Gmail extraction
 * all go through it, so they all get the fallback for free.
 *
 * A model that fails is put on a short cool-down (longer for daily-quota or
 * "model not found" errors) so later requests skip straight past it.
 *
 * Configure with `AI_MODELS` — a comma-separated, ordered list of
 * `provider:model` entries, provider ∈ {google, openrouter}:
 *
 *   AI_MODELS="google:gemini-flash-latest,google:gemini-flash-lite-latest,openrouter:openrouter/free"
 *
 * Without it, a default chain is built from whichever keys are present:
 *   GOOGLE_GENERATIVE_AI_API_KEY → free Google AI Studio key
 *   OPENROUTER_API_KEY           → free OpenRouter key (`:free` models)
 */

type Provider = "google" | "openrouter";
interface ModelSpec {
  provider: Provider;
  id: string;
}

/** Each Gemini model has its own free quota, so chaining several multiplies it. */
const DEFAULT_GOOGLE = ["gemini-flash-latest", "gemini-flash-lite-latest", "gemini-3.1-flash-lite"];
/**
 * Free OpenRouter models with tool + JSON support (checked Dec 2026; the
 * free roster changes — override with AI_MODELS). `openrouter/free` is
 * OpenRouter's router that picks any available free model: a last resort.
 */
const DEFAULT_OPENROUTER = [
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "z-ai/glm-5.3:free",
  "openrouter/free",
];

function hasKey(p: Provider): boolean {
  return p === "google" ? Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY) : Boolean(process.env.OPENROUTER_API_KEY);
}

let cachedChain: ModelSpec[] | null = null;

export function modelChain(): ModelSpec[] {
  if (cachedChain) return cachedChain;
  const specs: ModelSpec[] = [];
  const configured = process.env.AI_MODELS?.trim();

  if (configured) {
    for (const raw of configured.split(",")) {
      const entry = raw.trim();
      const i = entry.indexOf(":");
      if (i <= 0) continue;
      const provider = entry.slice(0, i) as Provider;
      const id = entry.slice(i + 1).trim();
      if ((provider === "google" || provider === "openrouter") && id) specs.push({ provider, id });
    }
  } else {
    // Back-compat: a single AI_MODEL / GEMINI_MODEL goes first.
    const legacy = process.env.AI_MODEL || process.env.GEMINI_MODEL;
    if (legacy) specs.push({ provider: legacy.includes("/") ? "openrouter" : "google", id: legacy });
    for (const id of DEFAULT_GOOGLE) specs.push({ provider: "google", id });
    for (const id of DEFAULT_OPENROUTER) specs.push({ provider: "openrouter", id });
  }

  const seen = new Set<string>();
  cachedChain = specs.filter((s) => {
    const k = `${s.provider}:${s.id}`;
    if (seen.has(k) || !hasKey(s.provider)) return false;
    seen.add(k);
    return true;
  });
  return cachedChain;
}

export function isAiConfigured(): boolean {
  return modelChain().length > 0;
}

/** Label for logs / `aiMeta.model`. */
export function aiModelId(): string {
  const chain = modelChain();
  if (!chain.length) return "unconfigured";
  return chain.length === 1 ? chain[0].id : `${chain[0].id} (+${chain.length - 1} fallbacks)`;
}

export const AI_NOT_CONFIGURED_MESSAGE =
  "No AI provider is configured. Set GOOGLE_GENERATIVE_AI_API_KEY (free at aistudio.google.com) and/or OPENROUTER_API_KEY (free at openrouter.ai).";

/* -------------------------------------------------------------------------- */
/*                               Instantiation                                */
/* -------------------------------------------------------------------------- */

const instances = new Map<string, LanguageModelV1>();

function instantiate(spec: ModelSpec): LanguageModelV1 {
  const key = `${spec.provider}:${spec.id}`;
  let model = instances.get(key);
  if (model) return model;
  if (spec.provider === "google") {
    model = createGoogleGenerativeAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY })(spec.id);
  } else {
    model = createOpenAI({
      baseURL: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY,
      compatibility: "compatible",
      headers: { "X-Title": "TrackFlow" },
    })(spec.id);
  }
  instances.set(key, model);
  return model;
}

/* -------------------------------------------------------------------------- */
/*                                 Cool-downs                                 */
/* -------------------------------------------------------------------------- */

/** Process-local: survives across requests on a warm serverless instance. */
const coolUntil = new Map<string, number>();

interface ErrorLike {
  message?: string;
  statusCode?: number;
  responseHeaders?: Record<string, string>;
  responseBody?: string;
  name?: string;
}

function isRateLimit(err: unknown): boolean {
  const e = (err ?? {}) as ErrorLike;
  const text = `${e.message ?? ""} ${e.responseBody ?? ""}`.toLowerCase();
  return e.statusCode === 429 || /rate.?limit|resource.?exhausted|quota|too many requests/.test(text);
}

function isDailyLimit(err: unknown): boolean {
  const e = (err ?? {}) as ErrorLike;
  const text = `${e.message ?? ""} ${e.responseBody ?? ""}`.toLowerCase();
  return isRateLimit(err) && /per.?day|daily|requests per day|rpd|free-models-per-day/.test(text);
}

function cooldownMs(err: unknown): number {
  const e = (err ?? {}) as ErrorLike;
  const status = e.statusCode;

  if (isRateLimit(err)) {
    // Daily quotas don't come back in a minute.
    if (isDailyLimit(err)) return 60 * 60_000;
    const retryAfter = Number(e.responseHeaders?.["retry-after"]);
    if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter * 1000, 10 * 60_000);
    return 60_000;
  }
  if (status === 401 || status === 403 || status === 404) return 60 * 60_000; // bad key / model gone
  if (status && status >= 500) return 20_000;
  return 10_000; // network blips, unsupported feature on this model, etc.
}

function describe(err: unknown): string {
  const e = (err ?? {}) as ErrorLike;
  const detail = e.message?.trim() || e.responseBody?.trim() || String(err);
  return `${e.statusCode ?? e.name ?? "error"}: ${detail.slice(0, 160)}`;
}

/* -------------------------------------------------------------------------- */
/*                               Fallback model                               */
/* -------------------------------------------------------------------------- */

/** Give up on a model that hangs, so the next one gets a chance. */
const ATTEMPT_TIMEOUT_MS = 25_000;
/** Same, for background reading, where the quick models come first. */
const FAST_ATTEMPT_TIMEOUT_MS = 15_000;
/**
 * Give up on the whole chain in time to still send a proper message: the host
 * ends the request at 60s, which the user would only see as "network error".
 */
const CHAIN_BUDGET_MS = 45_000;

type CallOptions = Parameters<LanguageModelV1["doGenerate"]>[0];

export class AiChainExhaustedError extends Error {
  constructor(
    public readonly attempts: string[],
    /** At least one model refused because of rate limits / quota. */
    public readonly rateLimited: boolean,
    /** Every model that answered said its DAILY allowance is gone. */
    public readonly dailyLimit = false,
    /** Seconds until the first model is worth trying again. */
    public readonly retryAfterSec = 30
  ) {
    super(`All AI models failed or are rate-limited (${attempts.join(" | ")})`);
    this.name = "AiChainExhaustedError";
  }
}

/** Some open models wrap JSON in ``` fences or add a preamble — unwrap it. */
function cleanJsonText(text: string | undefined): string | undefined {
  if (!text) return text;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.search(/[[{]/);
  return start > 0 ? body.slice(start) : body;
}

class FallbackChainModel implements LanguageModelV1 {
  readonly specificationVersion = "v1" as const;
  readonly provider = "trackflow.fallback";
  readonly modelId: string;
  // JSON mode + schema-in-prompt works across Gemini and OpenAI-compatible
  // free models (tool-mode objects are poorly supported by small models).
  readonly defaultObjectGenerationMode = "json" as const;
  readonly supportsStructuredOutputs = false;
  readonly supportsImageUrls = false;

  constructor(
    private readonly chain: ModelSpec[],
    private readonly attemptTimeoutMs = ATTEMPT_TIMEOUT_MS
  ) {
    this.modelId = chain.map((s) => s.id).join(" → ");
  }

  private ordered(): ModelSpec[] {
    const now = Date.now();
    const ready = this.chain.filter((s) => (coolUntil.get(`${s.provider}:${s.id}`) ?? 0) <= now);
    if (ready.length) return ready;
    // Everything is cooling down: try the one that recovers soonest anyway.
    return [...this.chain].sort(
      (a, b) => (coolUntil.get(`${a.provider}:${a.id}`) ?? 0) - (coolUntil.get(`${b.provider}:${b.id}`) ?? 0)
    );
  }

  private async run<T>(options: CallOptions, call: (m: LanguageModelV1, o: CallOptions) => PromiseLike<T>): Promise<T> {
    const attempts: string[] = [];
    let rateLimited = false;
    let daily = 0;
    let gone = 0; // bad key or retired model: says nothing about today's limits
    let soonest = Infinity;
    const deadline = Date.now() + CHAIN_BUDGET_MS;
    for (const spec of this.ordered()) {
      if (options.abortSignal?.aborted) break;
      const wait = Math.min(this.attemptTimeoutMs, deadline - Date.now());
      if (wait < 2_000) break;
      const key = `${spec.provider}:${spec.id}`;
      // Only covers the wait for a response: cleared before a stream is read.
      const timeout = new AbortController();
      const timer = setTimeout(
        () => timeout.abort(new DOMException(`No response in ${Math.round(wait / 1000)}s`, "TimeoutError")),
        wait
      );
      const abortSignal = options.abortSignal
        ? AbortSignal.any([options.abortSignal, timeout.signal])
        : timeout.signal;
      try {
        const result = await call(instantiate(spec), { ...options, abortSignal });
        coolUntil.delete(key);
        return result;
      } catch (err) {
        if (options.abortSignal?.aborted) throw err;
        rateLimited ||= isRateLimit(err);
        const ms = timeout.signal.aborted ? 2 * 60_000 : cooldownMs(err);
        coolUntil.set(key, Date.now() + ms);
        soonest = Math.min(soonest, ms);
        if (isDailyLimit(err)) daily++;
        else if ([401, 403, 404].includes((err as ErrorLike)?.statusCode ?? 0)) gone++;
        attempts.push(`${key} → ${describe(err)}`);
        console.warn(`[ai] ${key} failed, falling back (cool-down ${Math.round(ms / 1000)}s): ${describe(err)}`);
      } finally {
        clearTimeout(timer);
      }
    }
    throw new AiChainExhaustedError(
      attempts,
      rateLimited,
      daily > 0 && daily + gone === attempts.length,
      Number.isFinite(soonest) ? Math.ceil(soonest / 1000) : undefined
    );
  }

  async doGenerate(options: CallOptions) {
    const result = await this.run(options, (m, o) => m.doGenerate(o));
    if (options.mode.type === "object-json") {
      return { ...result, text: cleanJsonText(result.text) };
    }
    return result;
  }

  async doStream(options: CallOptions) {
    return this.run(options, (m, o) => m.doStream(o));
  }
}

let chainModel: FallbackChainModel | null = null;

/** Returns the fallback-chain model, or throws if no provider is set up. */
export function getModel(): LanguageModelV1 {
  const chain = modelChain();
  if (!chain.length) throw new Error(AI_NOT_CONFIGURED_MESSAGE);
  chainModel ??= new FallbackChainModel(chain);
  return chainModel;
}

let fastModel: FallbackChainModel | null = null;

/**
 * The same chain with the light Gemini models first. They answer in about a
 * second, where the bigger one can take most of a sync's time limit.
 */
export function getFastModel(): LanguageModelV1 {
  const chain = modelChain();
  if (!chain.length) throw new Error(AI_NOT_CONFIGURED_MESSAGE);
  const isLight = (s: ModelSpec) => s.provider === "google" && /lite/.test(s.id);
  fastModel ??= new FallbackChainModel(
    process.env.AI_MODELS?.trim() ? chain : [...chain.filter(isLight), ...chain.filter((s) => !isLight(s))],
    FAST_ATTEMPT_TIMEOUT_MS
  );
  return fastModel;
}

/**
 * True when the error means "AI is unavailable right now" — every model in
 * the chain was rate-limited / exhausted — so callers can defer work.
 */
export function isQuotaError(err: unknown): boolean {
  if (err instanceof AiChainExhaustedError) return err.rateLimited;
  const message = err instanceof Error ? err.message : String(err);
  return /quota|rate[_ -]?limit|429|resource[_ ]exhausted|all ai models failed/i.test(message);
}
