import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { POST } from "@/app/api/interviews/[sessionId]/answers/route";
import { ApiError } from "@/lib/api/errors";
import { COOKIE_NAME, createToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { createSession, findOwnedSession, toSessionView } from "@/lib/services/sessions";

// Replaces Gemini. Replies still go through the real schema.
const generateJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/gemini", () => ({ getGemini: () => ({ generateJson }) }));

type GeminiRequest = { input: string; schema: z.ZodType; allowFallback?: boolean };
const reply = {
  correctnessScore: 8,
  depthScore: 6,
  relevanceScore: 9,
  feedback: "Add an example.",
  strengths: ["Correct definition"],
  improvementPoints: ["Give an example"],
};
const busy = () => new ApiError(503, "AI_BUSY", "Busy", undefined, 30);

const email = `answers-${randomUUID()}@example.com`;
let studentId: string;

beforeAll(async () => {
  studentId = (await db.student.create({ data: { name: "Private Name", email } })).id;
});

afterAll(async () => {
  await db.student.delete({ where: { id: studentId } });
  await db.$disconnect();
});

beforeEach(() => {
  generateJson.mockReset();
  generateJson.mockImplementation(async ({ schema }: GeminiRequest) => schema.parse(reply));
});

async function startInterview() {
  const { id: sessionId } = await createSession({
    studentId,
    targetRole: "Python Developer",
    skills: ["Python"],
    difficulty: "BEGINNER",
  });
  await db.interviewSession.update({ where: { id: sessionId }, data: { status: "IN_PROGRESS" } });
  const { id: questionId } = await db.question.create({
    data: {
      sessionId,
      sequenceNumber: 1,
      text: "What is a tuple?",
      skill: "Python",
      difficulty: "BEGINNER",
      questionType: "CONCEPTUAL",
    },
  });
  return { sessionId, questionId };
}

type Interview = Awaited<ReturnType<typeof startInterview>>;

async function answer({ sessionId, questionId }: Interview, extra: object = {}) {
  const request = new NextRequest("http://localhost/api/test", {
    method: "POST",
    headers: { cookie: `${COOKIE_NAME}=${createToken(studentId)}` },
    body: JSON.stringify({ questionId, answerText: "An immutable sequence", ...extra }),
  });
  const response = await POST(request, { params: Promise.resolve({ sessionId }) });
  return {
    status: response.status,
    body: await response.json(),
    retryAfter: response.headers.get("retry-after"),
  };
}

const savedAnswer = async ({ sessionId }: Interview) =>
  (await findOwnedSession(sessionId, studentId))?.questions[0].answer;

describe("POST answers", () => {
  it("returns and stores three scores, our own total and feedback", async () => {
    const interview = await startInterview();
    const result = await answer(interview);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      answerId: expect.any(String),
      evaluationStatus: "COMPLETED",
      evaluation: { ...reply, totalScore: 7.7 },
    });
    expect((await savedAnswer(interview))?.evaluation).toMatchObject({ ...reply, totalScore: 7.7 });
  });

  it("sends Gemini the question and answer, but nothing that identifies the student", async () => {
    await answer(await startInterview());
    const request: GeminiRequest = generateJson.mock.calls[0][0];
    expect(JSON.parse(request.input)).toEqual({
      targetRole: "Python Developer",
      skill: "Python",
      difficulty: "BEGINNER",
      question: "What is a tuple?",
      answer: "An immutable sequence",
    });
    expect(JSON.stringify(request)).not.toMatch(new RegExp(`Private Name|${email}|${studentId}`));
    expect(request.allowFallback).toBeFalsy();
  });

  it("ignores scores sent by the browser", async () => {
    const result = await answer(await startInterview(), { correctnessScore: 10, totalScore: 10 });
    expect(result.body.evaluation.totalScore).toBe(7.7);
  });

  it("keeps the answer when the AI is busy, then scores it on retry", async () => {
    const interview = await startInterview();
    generateJson.mockRejectedValueOnce(busy());
    const first = await answer(interview);
    expect(first).toMatchObject({ status: 202, retryAfter: "30" });
    expect(first.body).toMatchObject({ evaluationStatus: "PENDING", evaluation: null });
    expect(await savedAnswer(interview)).toMatchObject({
      text: "An immutable sequence",
      evaluation: null,
    });

    const retry = await answer(interview);
    expect(retry.status).toBe(200);
    expect(retry.body.answerId).toBe(first.body.answerId);
  });

  it("does not let a student change a pending answer", async () => {
    const interview = await startInterview();
    generateJson.mockRejectedValueOnce(busy());
    await answer(interview);
    const changed = await answer(interview, { answerText: "Something better" });
    expect(changed.body.error.code).toBe("ALREADY_ANSWERED");
  });

  it("returns the stored evaluation when repeated, without scoring again", async () => {
    const interview = await startInterview();
    const first = await answer(interview);
    expect(await answer(interview)).toEqual(first);
    expect(generateJson).toHaveBeenCalledTimes(1);
  });

  it("stores one evaluation when two requests arrive at once", async () => {
    const interview = await startInterview();
    // Different scores, so a mismatch between the two responses would show.
    generateJson.mockResolvedValueOnce({ ...reply, correctnessScore: 2 });
    const [a, b] = await Promise.all([answer(interview), answer(interview)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toEqual(b.body);
    const answerId = a.body.answerId;
    expect(await db.evaluation.count({ where: { answerId } })).toBe(1);
  });

  it("includes the evaluation in the session, so the review page can show it", async () => {
    const interview = await startInterview();
    await answer(interview);
    const view = async () => {
      const session = await findOwnedSession(interview.sessionId, studentId);
      return toSessionView(session!).questions[0].answer;
    };
    expect(await view()).toMatchObject({
      evaluationStatus: "COMPLETED",
      evaluation: { ...reply, totalScore: 7.7 },
    });
  });

  it("does not score a pending answer after the interview has ended", async () => {
    const interview = await startInterview();
    generateJson.mockRejectedValueOnce(busy());
    await answer(interview);
    await db.interviewSession.update({
      where: { id: interview.sessionId },
      data: { status: "COMPLETED" },
    });
    expect((await answer(interview)).body.error.code).toBe("SESSION_NOT_ACTIVE");
  });
});
