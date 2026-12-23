import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createGemini, type GeminiOptions } from "@/lib/gemini";
import { generatedEvaluationSchema, questionsSchemaFor } from "@/lib/validation/ai-schemas";

// A local stand-in for Google's server. The real SDK talks to it over HTTP.
type Reply =
  | { status: number; body?: unknown; headers?: Record<string, string> }
  | "hang"
  | "disconnect";
let server: Server;
let baseUrl: string;
let replies: Reply[] = []; // the last reply repeats
let requests: { body: Record<string, unknown>; at: number }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      requests.push({ body: JSON.parse(raw), at: Date.now() });
      const reply = replies.length > 1 ? replies.shift()! : replies[0];
      if (reply === "hang") return;
      if (reply === "disconnect") return void req.socket.destroy();
      res.writeHead(reply.status, { "content-type": "application/json", ...reply.headers });
      res.end(JSON.stringify(reply.body ?? { error: { code: reply.status, message: "SECRET" } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  requests = [];
});

const says = (value: unknown, status = "completed"): Reply => ({
  status: 200,
  body: {
    object: "interaction",
    status,
    model: "test-model",
    steps: [
      {
        type: "model_output",
        content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
      },
    ],
    usage: { total_tokens: 30 },
  },
});

const evaluation = {
  correctnessScore: 8,
  depthScore: 6,
  relevanceScore: 9,
  feedback: "Add an example.",
  strengths: ["Correct definition"],
  improvementPoints: ["Give an example"],
};

function ask(overrides: Partial<GeminiOptions> = {}, allowFallback = false) {
  return createGemini({
    apiKey: "test-key",
    model: "test-model",
    maxConcurrent: 2,
    maxQueued: 10,
    maxAttempts: 3,
    attemptTimeoutMs: 300,
    totalTimeoutMs: 3_000,
    baseDelayMs: 5,
    baseUrl,
    ...overrides,
  }).generateJson({
    operation: "test",
    instructions: "Evaluate.",
    input: "PRIVATE ANSWER",
    schema: generatedEvaluationSchema,
    allowFallback,
  });
}

describe("Gemini service", () => {
  it("returns validated output and asks Google not to store the request", async () => {
    replies = [says(evaluation)];
    expect(await ask()).toEqual(evaluation);
    expect(requests).toHaveLength(1);
    expect(requests[0].body).toMatchObject({ store: false, model: "test-model" });
  });

  it.each<[string, Reply]>([
    ["text that is not JSON", says("Sure! Here you go")],
    ["a missing field", says({ ...evaluation, feedback: undefined })],
    ["a score above 10", says({ ...evaluation, depthScore: 11 })],
    ["a score of the wrong type", says({ ...evaluation, depthScore: "6" })],
    ["an unfinished response", says(evaluation, "incomplete")],
    ["a 429", { status: 429 }],
    ["a 503", { status: 503 }],
    ["a timeout", "hang"],
    ["a dropped connection", "disconnect"],
  ])("recovers from %s", async (_name, bad) => {
    replies = [bad, says(evaluation)];
    expect(await ask()).toEqual(evaluation);
    expect(requests).toHaveLength(2);
  });

  it.each<[string, Reply]>([
    ["malformed output", says("nope")],
    ["429s", { status: 429 }],
    ["500s", { status: 500 }],
    ["timeouts", "hang"],
  ])("gives up after 3 attempts of %s", async (_name, bad) => {
    replies = [bad];
    await expect(ask()).rejects.toMatchObject({ status: 503, code: "AI_BUSY" });
    expect(requests).toHaveLength(3);
  });

  it.each([400, 401, 403, 404])("does not retry a %i", async (status) => {
    replies = [{ status }];
    await expect(ask()).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
    expect(requests).toHaveLength(1);
  });

  it("does not call Google without a key", async () => {
    await expect(ask({ apiKey: undefined })).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(requests).toHaveLength(0);
  });

  it.each<[string, Reply]>([
    ["header", { status: 429, headers: { "retry-after": "1" } }],
    ["error body", { status: 429, body: { error: { details: [{ retryDelay: "1s" }] } } }],
  ])("waits as long as Google asks in the %s", async (_name, limited) => {
    replies = [limited, says(evaluation)];
    await ask();
    expect(requests[1].at - requests[0].at).toBeGreaterThanOrEqual(950);
  });

  it("gives up straight away if Google asks for a longer wait than we allow", async () => {
    replies = [{ status: 429, headers: { "retry-after": "60" } }];
    const start = Date.now();
    await expect(ask()).rejects.toMatchObject({ code: "AI_BUSY", retryAfterSeconds: 60 });
    expect(Date.now() - start).toBeLessThan(1_000);
    expect(requests).toHaveLength(1);
  });

  const overloaded: Reply = { status: 503, headers: { "retry-after": "60" } };
  const models = () => requests.map((r) => r.body.model);

  it("switches to the backup model at once when the main one is overloaded", async () => {
    replies = [overloaded, says(evaluation)];
    expect(await ask({ fallbackModel: "backup" }, true)).toEqual(evaluation);
    expect(models()).toEqual(["test-model", "backup"]);
  });

  it("never uses the backup model when the request does not allow it", async () => {
    replies = [{ status: 503 }];
    await expect(ask({ fallbackModel: "backup" })).rejects.toMatchObject({ code: "AI_BUSY" });
    expect(models()).toEqual(["test-model", "test-model", "test-model"]);
  });

  it("stays on the main model when only its output was malformed", async () => {
    replies = [says("nope"), says(evaluation)];
    await ask({ fallbackModel: "backup" }, true);
    expect(models()).toEqual(["test-model", "test-model"]);
  });

  it("logs the outcome but no student text, key or provider message", async () => {
    const lines: string[] = [];
    const spies = (["log", "warn"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation((line: string) => void lines.push(line)),
    );
    replies = [{ status: 429 }, says(evaluation)];
    await ask();
    spies.forEach((spy) => spy.mockRestore());
    expect(lines.map((l) => JSON.parse(l).outcome)).toEqual(["rate_limited", "ok"]);
    expect(lines.join()).not.toMatch(/PRIVATE|SECRET|test-key|Add an example/);
  });
});

describe("question schema", () => {
  const schema = questionsSchemaFor({
    skills: ["Python", "SQL"],
    difficulty: "BEGINNER",
    questionCount: 2,
    previousQuestions: ["What is a list?"],
  });
  const other = {
    text: "What is a JOIN?",
    skill: "SQL",
    difficulty: "BEGINNER",
    questionType: "CONCEPTUAL",
  };
  const question = {
    text: "What is Python?",
    skill: "Python",
    difficulty: "BEGINNER",
    questionType: "CONCEPTUAL",
  };

  it.each([
    [true, "a valid question", {}],
    [false, "empty text", { text: "  " }],
    [false, "an unknown difficulty", { difficulty: "EXPERT" }],
    [false, "a difficulty we did not ask for", { difficulty: "ADVANCED" }],
    [false, "a skill the student did not list", { skill: "Java" }],
    [false, "a repeat within the reply", { text: "what is a  join" }],
    [false, "a repeat of an earlier question", { text: "What is a list" }],
  ])("%s for %s", (valid, _name, change) => {
    const result = schema.safeParse({ questions: [other, { ...question, ...change }] });
    expect(result.success).toBe(valid);
  });

  it("rejects the wrong number of questions", () => {
    expect(schema.safeParse({ questions: [other] }).success).toBe(false);
  });
});
