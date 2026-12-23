// A stand-in for Google's Gemini server, so a load test costs nothing and does
// not use up the real quota. It answers in the same format, after a realistic
// delay, and sometimes fails the way the real one does.
import { createServer } from "node:http";

const MEDIAN_MS = 2_000;
const MIN_MS = 800;
const MAX_MS = 13_000;
const OVERLOADED_RATE = 0.02; // share of calls answered with a 503

let questionNumber = 0;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Most replies take about 2 seconds, and a few take much longer. */
function delayMs() {
  const u = 1 - Math.random();
  const bell = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
  return Math.min(MAX_MS, Math.max(MIN_MS, MEDIAN_MS * Math.exp(0.5 * bell)));
}

/** Builds a valid reply by looking at the JSON schema our app sent. */
function replyFor(schema) {
  const { questions, correctnessScore, suggestions } = schema.properties;
  if (questions) {
    const { skill, difficulty, questionType } = questions.items.properties;
    return {
      questions: Array.from({ length: questions.minItems }, () => ({
        text: `Load-test question ${++questionNumber}: explain one key idea and give an example.`,
        skill: pick(skill.enum),
        difficulty: pick(difficulty.enum),
        questionType: pick(questionType.enum),
      })),
    };
  }
  if (correctnessScore) {
    const level = pick([2, 5, 9]); // weak, mixed and strong, so every adaptive rule is used
    return {
      correctnessScore: level,
      depthScore: Math.max(0, level - 1),
      relevanceScore: level,
      feedback: "You covered the main idea. Add an example and explain one trade-off.",
      strengths: ["Clear main point"],
      improvementPoints: ["Add a concrete example", "Explain a trade-off"],
    };
  }
  if (suggestions) {
    return {
      strengths: ["Clear explanations"],
      weakAreas: ["Few concrete examples"],
      suggestions: ["Practise explaining trade-offs aloud."],
    };
  }
  throw new Error("The fake Gemini does not know this schema.");
}

export function startFakeGemini() {
  const stats = { calls: 0, overloaded: 0, active: 0, mostActive: 0 };
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    stats.calls++;
    stats.mostActive = Math.max(stats.mostActive, ++stats.active);

    const send = (status, body) => {
      stats.active--;
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (Math.random() < OVERLOADED_RATE) {
      stats.overloaded++;
      return setTimeout(() => send(503, { error: { code: 503, message: "High demand" } }), 300);
    }
    const { model, response_format } = JSON.parse(raw);
    const text = JSON.stringify(replyFor(response_format.schema));
    setTimeout(
      () =>
        send(200, {
          object: "interaction",
          status: "completed",
          model,
          steps: [{ type: "model_output", content: [{ type: "text", text }] }],
          usage: { total_tokens: 500 },
        }),
      delayMs(),
    );
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        stats,
        stop: () => {
          server.closeAllConnections();
          server.close();
        },
      });
    });
  });
}
