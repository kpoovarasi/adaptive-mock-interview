import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { POST } from "@/app/api/interviews/[sessionId]/questions/route";
import { ApiError } from "@/lib/api/errors";
import { COOKIE_NAME, createToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { createSession, findOwnedSession } from "@/lib/services/sessions";

// Replaces Gemini. Replies still go through the real schema for the request.
const generateJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/gemini", () => ({ getGemini: () => ({ generateJson }) }));

type GeminiRequest = { input: string; schema: z.ZodType; allowFallback?: boolean };
let counter = 0;
const writeQuestions = async ({ input, schema }: GeminiRequest) => {
  const { skills, difficulty, questionCount } = JSON.parse(input);
  return schema.parse({
    questions: Array.from({ length: questionCount }, () => ({
      text: `Question ${++counter}?`,
      skill: skills[0],
      difficulty,
      questionType: "CONCEPTUAL",
    })),
  });
};

let studentId: string;

beforeAll(async () => {
  const email = `questions-${randomUUID()}@example.com`;
  studentId = (await db.student.create({ data: { name: "Q", email } })).id;
});

afterAll(async () => {
  await db.student.delete({ where: { id: studentId } });
  await db.$disconnect();
});

beforeEach(() => {
  generateJson.mockReset().mockImplementation(writeQuestions);
});

const newSession = async (questionLimit = 5) =>
  (
    await createSession({
      studentId,
      targetRole: "Data Analyst",
      skills: ["SQL", "Excel"],
      difficulty: "INTERMEDIATE",
      questionLimit,
    })
  ).id;

async function start(sessionId: string, body: object = {}) {
  const request = new NextRequest("http://localhost/api/test", {
    method: "POST",
    headers: { cookie: `${COOKIE_NAME}=${createToken(studentId)}` },
    body: JSON.stringify(body),
  });
  const response = await POST(request, { params: Promise.resolve({ sessionId }) });
  return { status: response.status, body: await response.json() };
}

describe("POST questions", () => {
  it("sends the profile to Gemini, saves the question and starts the interview", async () => {
    const sessionId = await newSession();
    const result = await start(sessionId);
    expect(result.status).toBe(200);

    const request: GeminiRequest = generateJson.mock.calls[0][0];
    expect(JSON.parse(request.input)).toEqual({
      targetRole: "Data Analyst",
      skills: ["SQL", "Excel"],
      difficulty: "INTERMEDIATE",
      questionCount: 1,
      previousQuestions: [],
    });
    expect(request.allowFallback).toBe(true);

    const session = await findOwnedSession(sessionId, studentId);
    expect(session).toMatchObject({ status: "IN_PROGRESS", startedAt: expect.any(Date) });
    expect(session?.questions.map((q) => q.id)).toEqual([result.body.questions[0].id]);
  });

  it("numbers a batch in order and stays within the question limit", async () => {
    const result = await start(await newSession(3), { questionCount: 5 });
    const numbers = result.body.questions.map((q: { sequenceNumber: number }) => q.sequenceNumber);
    expect(numbers).toEqual([1, 2, 3]);
  });

  it("returns the same questions when repeated, without calling Gemini again", async () => {
    const sessionId = await newSession();
    const first = await start(sessionId);
    const second = await start(sessionId);
    expect(second).toEqual(first);
    expect(generateJson).toHaveBeenCalledTimes(1);
  });

  it("creates one set of questions when two requests arrive at once", async () => {
    const sessionId = await newSession();
    const [a, b] = await Promise.all([start(sessionId), start(sessionId)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toEqual(b.body);
    expect(await db.question.count({ where: { sessionId } })).toBe(1);
  });

  it("saves nothing if Gemini fails, so the student can try again", async () => {
    const sessionId = await newSession();
    generateJson.mockRejectedValueOnce(new ApiError(503, "AI_BUSY", "Busy", undefined, 5));
    expect((await start(sessionId)).body.error.code).toBe("AI_BUSY");
    expect(await findOwnedSession(sessionId, studentId)).toMatchObject({
      status: "NOT_STARTED",
      questions: [],
    });
    expect((await start(sessionId)).status).toBe(200);
  });

  it("does not start a failed interview", async () => {
    const sessionId = await newSession();
    await db.interviewSession.update({ where: { id: sessionId }, data: { status: "FAILED" } });
    expect((await start(sessionId)).body.error.code).toBe("SESSION_NOT_ACTIVE");
    expect(generateJson).not.toHaveBeenCalled();
  });
});
