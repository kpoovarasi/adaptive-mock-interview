import { randomUUID } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as postAnswer } from "@/app/api/interviews/[sessionId]/answers/route";
import { POST as postComplete } from "@/app/api/interviews/[sessionId]/complete/route";
import { POST as postNext } from "@/app/api/interviews/[sessionId]/next-question/route";
import { POST as postQuestions } from "@/app/api/interviews/[sessionId]/questions/route";
import { GET as getInterview } from "@/app/api/interviews/[sessionId]/route";
import { POST as postInterview } from "@/app/api/interviews/route";
import { GET as getReport } from "@/app/api/reports/[sessionId]/route";
import { POST as postStudent } from "@/app/api/students/route";
import { ApiError } from "@/lib/api/errors";
import { route } from "@/lib/api/route";
import { COOKIE_NAME, createToken } from "@/lib/auth";
import { db } from "@/lib/db";

type Handler = (
  request: NextRequest,
  context: { params: Promise<{ sessionId: string }> },
) => Promise<NextResponse>;

const run = randomUUID();
const email = (name: string) => `${name}-${run}@example.com`;

/** Calls a route the way Next.js would. A string body is sent unchanged. */
async function call(
  handler: Handler,
  options: { as?: string; sessionId?: string; body?: unknown } = {},
) {
  const { as, sessionId = "", body } = options;
  const request = new NextRequest("http://localhost/api/test", {
    method: "POST",
    headers: as ? { cookie: `${COOKIE_NAME}=${createToken(as)}` } : {},
    body: typeof body === "string" || body === undefined ? body : JSON.stringify(body),
  });
  const response = await handler(request, { params: Promise.resolve({ sessionId }) });
  return { status: response.status, body: await response.json(), response };
}

const profile = { skills: ["Python", "SQL"], targetRole: "Python Developer", difficulty: "BEGINNER" };
let alice: string;
let bob: string;

async function newInterview(studentId = alice, body: object = profile): Promise<string> {
  const result = await call(postInterview, { as: studentId, body });
  expect(result.status).toBe(201);
  return result.body.sessionId;
}

/** Until Phase 6 generates questions, tests add them directly. */
async function newStartedInterview(questionCount = 1) {
  const sessionId = await newInterview();
  await db.interviewSession.update({ where: { id: sessionId }, data: { status: "IN_PROGRESS" } });
  const questionIds: string[] = [];
  for (let n = 1; n <= questionCount; n++) {
    const { id } = await db.question.create({
      data: {
        sessionId,
        sequenceNumber: n,
        text: `Question ${n}`,
        skill: "Python",
        difficulty: "BEGINNER",
        questionType: "CONCEPTUAL",
      },
    });
    questionIds.push(id);
  }
  return { sessionId, questionIds };
}

const evaluate = (answerId: string) =>
  db.evaluation.create({
    data: {
      answerId,
      correctnessScore: 8,
      depthScore: 6,
      relevanceScore: 9,
      totalScore: 7.7,
      feedback: "Good",
      strengths: [],
      improvementPoints: [],
    },
  });

beforeAll(async () => {
  const make = async (name: string) =>
    (await call(postStudent, { body: { name, email: email(name) } })).body.studentId;
  [alice, bob] = [await make("alice"), await make("bob")];
});

afterAll(async () => {
  await db.student.deleteMany({ where: { email: { endsWith: `-${run}@example.com` } } });
  await db.$disconnect();
});

describe("every session route", () => {
  const routes: [string, Handler, object][] = [
    ["GET interview", getInterview, {}],
    ["POST questions", postQuestions, {}],
    ["POST answers", postAnswer, { questionId: randomUUID(), answerText: "x" }],
    ["POST next-question", postNext, {}],
    ["POST complete", postComplete, {}],
    ["GET report", getReport, {}],
  ];

  it.each(routes)("%s: 401 without a cookie", async (_name, handler, body) => {
    const sessionId = await newInterview();
    expect((await call(handler, { sessionId, body })).status).toBe(401);
  });

  it.each(routes)("%s: 404 for another student's session", async (_name, handler, body) => {
    const sessionId = await newInterview(alice);
    const result = await call(handler, { as: bob, sessionId, body });
    expect(result.status).toBe(404);
    expect(result.body.error.code).toBe("SESSION_NOT_FOUND");
  });

  it.each(routes)("%s: 400 for a malformed session ID", async (_name, handler, body) => {
    expect((await call(handler, { as: alice, sessionId: "123", body })).status).toBe(400);
  });
});

it("sends the Retry-After header when an error has a wait time", async () => {
  const busy = route(async () => {
    throw new ApiError(503, "AI_BUSY", "Busy", undefined, 30);
  });
  const result = await call(busy);
  expect(result.status).toBe(503);
  expect(result.response.headers.get("retry-after")).toBe("30");
});

describe("POST /api/students", () => {
  it("creates a student and sets a protected cookie", async () => {
    const result = await call(postStudent, {
      body: { name: " Cara ", email: email("CARA").toUpperCase() },
    });
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({ name: "Cara", email: email("cara") });
    const cookie = result.response.headers.get("set-cookie");
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
  });

  it("does not hand over an existing account to someone who knows the email", async () => {
    for (const as of [undefined, bob]) {
      const result = await call(postStudent, { as, body: { name: "x", email: email("alice") } });
      expect(result.status).toBe(409);
      expect(result.response.headers.get("set-cookie")).toBeNull();
    }
  });

  it("returns the profile to its current owner", async () => {
    const result = await call(postStudent, {
      as: alice,
      body: { name: "alice", email: email("alice") },
    });
    expect(result.status).toBe(200);
    expect(result.body.studentId).toBe(alice);
  });

  it("rejects bad input with field details and a request ID", async () => {
    const result = await call(postStudent, { body: { name: "", email: "nope" } });
    expect(result.status).toBe(400);
    const fields = result.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(["name", "email"]);
    expect(result.body.error.requestId).toBe(result.response.headers.get("x-request-id"));
  });

  it("rejects invalid JSON", async () => {
    const result = await call(postStudent, { body: "{oops" });
    expect(result.body.error.code).toBe("INVALID_JSON");
  });
});

describe("POST /api/interviews", () => {
  it("ignores a studentId and status sent by the browser", async () => {
    const sessionId = await newInterview(alice, { ...profile, studentId: bob, status: "COMPLETED" });
    const row = await db.interviewSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(row).toMatchObject({ studentId: alice, status: "NOT_STARTED", questionLimit: 5 });
  });

  it.each([
    ["no skills", { skills: [] }],
    ["unknown difficulty", { difficulty: "EXPERT" }],
    ["blank role", { targetRole: "  " }],
    ["NUL character", { targetRole: "a\0b" }],
    ["too many questions", { questionLimit: 100 }],
  ])("rejects %s", async (_name, change) => {
    const result = await call(postInterview, { as: alice, body: { ...profile, ...change } });
    expect(result.status).toBe(400);
  });

  it("returns 401 if there is no cookie or the student was deleted", async () => {
    expect((await call(postInterview, { body: profile })).status).toBe(401);
    expect((await call(postInterview, { as: randomUUID(), body: profile })).status).toBe(401);
  });
});

describe("POST answers", () => {
  it("saves the answer and shows it in the session", async () => {
    const { sessionId, questionIds } = await newStartedInterview(2);
    const body = { questionId: questionIds[0], answerText: "A language", correctnessScore: 10 };
    const result = await call(postAnswer, { as: alice, sessionId, body });
    expect(result.status).toBe(202);

    const session = (await call(getInterview, { as: alice, sessionId })).body;
    expect(session.progress).toEqual({
      answered: 1,
      questionLimit: 5,
      currentQuestionId: questionIds[1],
    });
    expect(session.questions[0].answer).toMatchObject({ text: "A language", evaluation: null });
  });

  it("stores one answer when the same request arrives twice at once", async () => {
    const { sessionId, questionIds } = await newStartedInterview();
    const send = () =>
      call(postAnswer, {
        as: alice,
        sessionId,
        body: { questionId: questionIds[0], answerText: "Same" },
      });
    const [a, b] = await Promise.all([send(), send()]);
    expect([a.status, b.status]).toEqual([202, 202]);
    expect(a.body.answerId).toBe(b.body.answerId);
  });

  it("keeps only one of two different simultaneous answers", async () => {
    const { sessionId, questionIds } = await newStartedInterview();
    const send = (answerText: string) =>
      call(postAnswer, { as: alice, sessionId, body: { questionId: questionIds[0], answerText } });
    const results = await Promise.all([send("One"), send("Two")]);
    expect(results.map((r) => r.status).sort()).toEqual([202, 409]);
  });

  it("rejects a later question, another session's question and an inactive session", async () => {
    const one = await newStartedInterview(2);
    const two = await newStartedInterview();
    const send = (questionId: string) =>
      call(postAnswer, {
        as: alice,
        sessionId: one.sessionId,
        body: { questionId, answerText: "x" },
      });
    expect((await send(one.questionIds[1])).body.error.code).toBe("NOT_CURRENT_QUESTION");
    expect((await send(two.questionIds[0])).body.error.code).toBe("QUESTION_NOT_FOUND");

    await db.interviewSession.update({ where: { id: one.sessionId }, data: { status: "FAILED" } });
    expect((await send(one.questionIds[0])).body.error.code).toBe("SESSION_NOT_ACTIVE");
  });
});

describe("routes waiting for AI", () => {
  const code = async (handler: Handler, sessionId: string) =>
    (await call(handler, { as: alice, sessionId })).body.error?.code;

  it("questions: 503 for a new session, existing questions otherwise", async () => {
    expect(await code(postQuestions, await newInterview())).toBe("AI_UNAVAILABLE");
    const { sessionId, questionIds } = await newStartedInterview();
    const result = await call(postQuestions, { as: alice, sessionId });
    expect(result.body.questions[0].id).toBe(questionIds[0]);
  });

  it("next-question: checks each step before needing AI", async () => {
    expect(await code(postNext, await newInterview())).toBe("SESSION_NOT_ACTIVE");
    const { sessionId, questionIds } = await newStartedInterview();
    expect(await code(postNext, sessionId)).toBe("QUESTION_UNANSWERED");

    const body = { questionId: questionIds[0], answerText: "x" };
    const { answerId } = (await call(postAnswer, { as: alice, sessionId, body })).body;
    expect(await code(postNext, sessionId)).toBe("EVALUATION_PENDING");
    await evaluate(answerId);
    expect(await code(postNext, sessionId)).toBe("AI_UNAVAILABLE");

    await db.interviewSession.update({ where: { id: sessionId }, data: { questionLimit: 1 } });
    expect(await code(postNext, sessionId)).toBe("QUESTION_LIMIT_REACHED");
  });

  it("complete and report: before and after a report exists", async () => {
    const { sessionId, questionIds } = await newStartedInterview();
    expect(await code(postComplete, sessionId)).toBe("NO_ANSWERS");
    expect(await code(getReport, sessionId)).toBe("REPORT_NOT_FOUND");
    const body = { questionId: questionIds[0], answerText: "x" };
    await call(postAnswer, { as: alice, sessionId, body });
    expect(await code(postComplete, sessionId)).toBe("AI_UNAVAILABLE");

    const report = await db.finalReport.create({
      data: { sessionId, overallScore: 7.7, strengths: ["a"], weakAreas: [], suggestions: [] },
    });
    await db.interviewSession.update({ where: { id: sessionId }, data: { status: "COMPLETED" } });
    expect((await call(postComplete, { as: alice, sessionId })).body).toEqual({
      status: "COMPLETED",
      reportId: report.id,
    });
    expect((await call(getReport, { as: alice, sessionId })).body).toMatchObject({
      overallScore: 7.7,
      strengths: ["a"],
    });
  });
});
