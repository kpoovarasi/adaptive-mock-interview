// Starts the production build for the browser tests, with the test database and
// a fake Gemini whose scores depend on words in the answer.
import "dotenv/config";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith("_test")) {
  console.error("TEST_DATABASE_URL must name a database ending in _test. See .env.example.");
  process.exit(1);
}

let questionNumber = 0;
const failedOnce = new Set();

function replyFor(schema, input) {
  const { questions, correctnessScore } = schema.properties;
  if (questions) {
    const { skill, difficulty } = questions.items.properties;
    return {
      questions: Array.from({ length: questions.minItems }, () => ({
        text: `Test question ${++questionNumber}`,
        skill: skill.enum[0],
        difficulty: difficulty.enum[0],
        questionType: "CONCEPTUAL",
      })),
    };
  }
  if (correctnessScore) {
    const score = input.includes("STRONG") ? 9 : 2;
    return {
      correctnessScore: score,
      depthScore: score,
      relevanceScore: score,
      feedback: `Feedback for a score of ${score}.`,
      strengths: ["Clear wording"],
      improvementPoints: ["Add an example"],
    };
  }
  return {
    strengths: ["Report strength"],
    weakAreas: ["Report weak area"],
    suggestions: ["Report suggestion"],
  };
}

const gemini = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const { input, model, response_format } = JSON.parse(raw);
  const send = (status, body) => {
    response.writeHead(status, { "content-type": "application/json", "retry-after": "60" });
    response.end(JSON.stringify(body));
  };

  // An answer containing BUSY-something is refused the first time only.
  const busy = /BUSY-\w+/.exec(input)?.[0];
  if (busy && !failedOnce.has(busy)) {
    failedOnce.add(busy);
    return send(503, { error: { code: 503, message: "High demand" } });
  }
  const text = JSON.stringify(replyFor(response_format.schema, input));
  send(200, {
    object: "interaction",
    status: "completed",
    model,
    steps: [{ type: "model_output", content: [{ type: "text", text }] }],
  });
});
await new Promise((resolve) => gemini.listen(0, "127.0.0.1", resolve));

const env = {
  ...process.env,
  DATABASE_URL: databaseUrl,
  GEMINI_API_KEY: "fake-key-for-tests",
  GEMINI_BASE_URL: `http://127.0.0.1:${gemini.address().port}`,
  SESSION_SECRET: "test-only-secret-test-only-secret-1234",
};
execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env });
const app = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", process.env.E2E_PORT],
  { env, stdio: "inherit" },
);
app.on("exit", (code) => process.exit(code ?? 1));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => app.kill());
