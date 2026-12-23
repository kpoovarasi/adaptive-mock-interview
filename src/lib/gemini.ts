import "server-only"; // the build fails if browser code imports this file
import { setTimeout as sleep } from "node:timers/promises";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { positiveInt } from "@/lib/env";
import { Limiter, LimiterBusyError } from "@/lib/limiter";
import { metrics } from "@/lib/metrics";

type Failure =
  | "timeout"
  | "network"
  | "rate_limited"
  | "server_error"
  | "malformed_output"
  | "auth"
  | "bad_request";

// Worth another try. "auth" and "bad_request" would only fail again.
const RETRYABLE: Failure[] = [
  "timeout",
  "network",
  "rate_limited",
  "server_error",
  "malformed_output",
];

const aiBusy = (retryAfterMs = 0) =>
  new ApiError(
    503,
    "AI_BUSY",
    "The AI service is busy. Please try again in a moment.",
    undefined,
    Math.max(5, Math.ceil(retryAfterMs / 1000)),
  );
const aiUnavailable = () =>
  new ApiError(503, "AI_UNAVAILABLE", "The AI service is unavailable right now.");

export type GeminiOptions = {
  apiKey: string | undefined;
  model: string;
  fallbackModel?: string; // used when `model` is overloaded, if the request allows it
  maxConcurrent: number; // calls running at once in this app process
  maxQueued: number; // calls allowed to wait for a free slot
  maxAttempts: number; // first try plus retries
  attemptTimeoutMs: number; // limit for one call
  totalTimeoutMs: number; // limit for everything: waiting, calls and retries
  baseDelayMs: number; // first retry delay; doubles each time
  baseUrl?: string; // tests and load tests point this at a fake Gemini server
};

export function createGemini(options: GeminiOptions) {
  const limiter = new Limiter(options.maxConcurrent, options.maxQueued);
  const client = options.apiKey
    ? new GoogleGenAI({
        apiKey: options.apiKey,
        httpOptions: options.baseUrl ? { baseUrl: options.baseUrl } : undefined,
      })
    : null;

  /** Asks Gemini for JSON matching `schema`, and checks that it really does. */
  async function generateJson<T extends z.ZodType>(request: {
    operation: string; // short name for the logs, e.g. "evaluate_answer"
    instructions: string;
    input: string;
    schema: T;
    allowFallback?: boolean; // off for scoring, so one model grades every answer
  }): Promise<z.output<T>> {
    const { operation, schema } = request;
    if (!client) {
      log({ operation, outcome: "auth" });
      throw aiUnavailable();
    }

    const jsonSchema = z.toJSONSchema(schema);
    delete jsonSchema.$schema;
    const deadline = Date.now() + options.totalTimeoutMs;
    let model = options.model;

    for (let attempt = 1; ; attempt++) {
      const queuedAt = Date.now();
      let startedAt = queuedAt;
      let failure: Failure;
      let retryAfterMs = 0;

      try {
        const interaction = await limiter.run(() => {
          startedAt = Date.now();
          return client.interactions.create(
            {
              model,
              store: false, // do not keep students' answers for later retrieval
              system_instruction: request.instructions,
              input: request.input,
              generation_config: { thinking_level: "low" },
              response_format: {
                type: "text",
                mime_type: "application/json",
                schema: jsonSchema,
              },
            },
            {
              maxRetries: 0, // this function does its own limited retries
              timeout: Math.max(1, Math.min(options.attemptTimeoutMs, deadline - startedAt)),
            },
          );
        }, deadline - queuedAt);

        const output =
          interaction.status === "completed"
            ? schema.safeParse(parseJson(interaction.output_text))
            : null;
        if (output?.success) {
          log({
            operation,
            model,
            attempt,
            outcome: "ok",
            queueMs: startedAt - queuedAt,
            durationMs: Date.now() - startedAt,
            tokens: interaction.usage?.total_tokens,
          });
          return output.data;
        }
        failure = "malformed_output";
      } catch (error) {
        if (error instanceof LimiterBusyError) {
          log({ operation, model, attempt, outcome: "queue_busy", queueMs: Date.now() - queuedAt });
          throw aiBusy();
        }
        failure = classify(error);
        retryAfterMs = readRetryAfter(error);
      }

      log({
        operation,
        model,
        attempt,
        outcome: failure,
        queueMs: startedAt - queuedAt,
        durationMs: Date.now() - startedAt,
        retryAfterMs: retryAfterMs || undefined,
      });
      if (!RETRYABLE.includes(failure)) throw aiUnavailable();

      // The backup model has its own capacity, so the main model's requested
      // wait does not apply to it.
      const overloaded = ["rate_limited", "server_error", "timeout"].includes(failure);
      if (request.allowFallback && options.fallbackModel && overloaded && model === options.model) {
        model = options.fallbackModel;
        retryAfterMs = 0;
      }

      // Wait longer after each failure. The random part stops many failed
      // requests from all retrying at the same moment.
      const backoff = options.baseDelayMs * 2 ** (attempt - 1) * (0.5 + Math.random());
      const delay = Math.max(backoff, retryAfterMs);
      if (attempt >= options.maxAttempts || Date.now() + delay >= deadline) {
        throw aiBusy(retryAfterMs);
      }
      await sleep(delay);
    }
  }

  /** Never logs prompts, answers or error messages: they may hold student data. */
  function log(fields: {
    operation: string;
    outcome: Failure | "ok" | "queue_busy";
    queueMs?: number;
    durationMs?: number;
    [other: string]: unknown;
  }) {
    metrics.aiCall(fields.outcome, fields.queueMs ?? 0, fields.durationMs);
    console[fields.outcome === "ok" ? "log" : "warn"](
      JSON.stringify({
        time: new Date().toISOString(),
        event: "gemini",
        ...fields,
      }),
    );
  }

  /** Calls running and waiting right now, and the limits for both. */
  return { generateJson, stats: () => ({ queue: limiter.stats }) };
}

function parseJson(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return undefined; // fails schema validation
  }
}

function classify(error: unknown): Failure {
  const { name, status } = error as { name?: string; status?: number };
  if (name === "APIConnectionTimeoutError" || status === 408) return "timeout";
  if (status === undefined) return "network";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server_error";
  if (status < 300) return "malformed_output"; // success status, unreadable body
  // Google reports an invalid key as 400, so look for its reason code too.
  if (status === 401 || status === 403 || bodyOf(error).includes("API_KEY_INVALID")) return "auth";
  return "bad_request";
}

/** Google may state the wait in a header or inside the error body. */
function readRetryAfter(error: unknown): number {
  const { headers } = error as { headers?: unknown };
  const header = headers instanceof Headers ? headers.get("retry-after") : null;
  const seconds = Number(header ?? /"retryDelay":\s*"([\d.]+)s"/.exec(bodyOf(error))?.[1]);
  return Number.isFinite(seconds) ? seconds * 1000 : 0;
}

function bodyOf(error: unknown): string {
  const { body } = error as { body?: unknown };
  return typeof body === "string" ? body : (JSON.stringify(body) ?? "");
}

// Next.js can load a module more than once, so the shared instance lives on
// globalThis. Otherwise each copy would have its own concurrency limit.
const globalForGemini = globalThis as unknown as {
  gemini?: ReturnType<typeof createGemini>;
};

/** The app's shared Gemini service, created on first use. */
export function getGemini() {
  return (globalForGemini.gemini ??= createGemini({
    apiKey: process.env.GEMINI_API_KEY,
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    fallbackModel: process.env.GEMINI_FALLBACK_MODEL || "gemini-helium",
    maxConcurrent: positiveInt("GEMINI_MAX_CONCURRENCY", 8),
    maxQueued: positiveInt("GEMINI_MAX_QUEUE", 200),
    maxAttempts: 3,
    attemptTimeoutMs: 15_000,
    totalTimeoutMs: 30_000,
    baseDelayMs: 500,
    baseUrl: process.env.GEMINI_BASE_URL || undefined,
  }));
}
