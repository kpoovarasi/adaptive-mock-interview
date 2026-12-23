import { randomUUID } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { POST as postAnswer } from "@/app/api/interviews/[sessionId]/answers/route";
import { POST as postComplete } from "@/app/api/interviews/[sessionId]/complete/route";
import { POST as postNext } from "@/app/api/interviews/[sessionId]/next-question/route";
import { GET as getReport } from "@/app/api/reports/[sessionId]/route";
import { ApiError } from "@/lib/api/errors";
import { COOKIE_NAME, createToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { createSession, findOwnedSession } from "@/lib/services/sessions";

// Replaces Gemini. Replies still go through the real schema.
const generateJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/gemini", () => ({ getGemini: () => ({ generateJson }) }));

const reportText = {
  strengths: ["Explains Python basics clearly"],
  weakAreas: ["Few examples"],
  suggestions: ["Prepare one example per topic"],
};

type Handler = (
  request: NextRequest,
  context: { params: Promise<{ sessionId: string }> },
) => Promise<NextResponse>;

let studentId: string;

beforeAll(async () => {
  const email = `complete-${randomUUID()}@example.com`;
  studentId = (await db.student.create({ data: { name: "Private Name", email } })).id;
});

afterAll(async () => {
  await db.student.delete({ where: { id: studentId } });
  await db.$disconnect();
});

beforeEach(() => {
  generateJson.mockReset();
  generateJson.mockImplementation(async ({ schema }: { schema: z.ZodType }) =>
    schema.parse(reportText),
  );
});

async function call(handler: Handler, sessionId: string, body: object = {}) {
  const request = new NextRequest("http://localhost/api/test", {
    method: "POST",
    headers: { cookie: `${COOKIE_NAME}=${createToken(studentId)}` },
    body: JSON.stringify(body),
  });
  const response = await handler(request, { params: Promise.resolve({ sessionId }) });
  return { status: response.status, body: await response.json() };
}

/** One question per score: a number is scored, "pending" is not, "open" is unanswered. */
async function interviewWith(scores: (number | "pending" | "open")[], questionLimit = 3) {
  const { id: sessionId } = await createSession({
    studentId,
    targetRole: "Python Developer",
    skills: ["Python"],
    difficulty: "BEGINNER",
    questionLimit,
  });
  await db.interviewSession.update({ where: { id: sessionId }, data: { status: "IN_PROGRESS" } });
  const questionIds: string[] = [];
  for (const [index, score] of scores.entries()) {
    const evaluation = typeof score === "number" && {
      correctnessScore: score,
      depthScore: score,
      relevanceScore: score,
      totalScore: score,
      feedback: "Feedback",
      strengths: [`Strength ${index + 1}`],
      improvementPoints: ["Give an example"],
    };
    const question = await db.question.create({
      data: {
        sessionId,
        sequenceNumber: index + 1,
        text: `Question ${index + 1}?`,
        skill: "Python",
        difficulty: "BEGINNER",
        questionType: "CONCEPTUAL",
        answer:
          score === "open"
            ? undefined
            : {
                create: {
                  text: "SECRET ANSWER",
                  evaluation: evaluation ? { create: evaluation } : undefined,
                },
              },
      },
    });
    questionIds.push(question.id);
  }
  return { sessionId, questionIds };
}

const ended = { completionReason: "STUDENT_ENDED" };

describe("POST complete", () => {
  it("saves one report with our own score and closes the interview", async () => {
    const { sessionId } = await interviewWith([9, 4, 7.5]);
    const result = await call(postComplete, sessionId);
    expect(result).toEqual({
      status: 200,
      body: { status: "COMPLETED", reportId: expect.any(String) },
    });

    const session = await findOwnedSession(sessionId, studentId);
    expect(session).toMatchObject({ status: "COMPLETED", completedAt: expect.any(Date) });
    expect((await call(getReport, sessionId)).body).toMatchObject({
      reportId: result.body.reportId,
      targetRole: "Python Developer",
      questionsAnswered: 3,
      overallScore: 6.8, // (9 + 4 + 7.5) / 3
      averageScores: { correctness: 6.8, depth: 6.8, relevance: 6.8 },
      ...reportText,
    });
  });

  it("sends Gemini only this interview's evaluations, without answers or identity", async () => {
    await interviewWith([1]); // another interview, which must not appear
    const { sessionId } = await interviewWith([9, 8, 7]);
    await call(postComplete, sessionId);
    const request = generateJson.mock.calls[0][0];
    expect(JSON.parse(request.input).answers.map((a: { totalScore: number }) => a.totalScore)).toEqual([
      9, 8, 7,
    ]);
    expect(JSON.stringify(request)).not.toMatch(/SECRET ANSWER|Private Name/);
  });

  it("lets a student finish early, and leaves out the unanswered question", async () => {
    const { sessionId } = await interviewWith([8, "open"]);
    expect((await call(postComplete, sessionId)).body.error.code).toBe("INTERVIEW_NOT_FINISHED");
    expect((await call(postComplete, sessionId, ended)).status).toBe(200);
    expect((await call(getReport, sessionId)).body).toMatchObject({
      questionsAnswered: 1,
      overallScore: 8,
    });
  });

  it("needs at least one answer, and every answer scored", async () => {
    const { sessionId: none } = await interviewWith(["open"]);
    expect((await call(postComplete, none, ended)).body.error.code).toBe("NO_ANSWERS");
    const { sessionId: pending } = await interviewWith([8, "pending"]);
    expect((await call(postComplete, pending, ended)).body.error.code).toBe("EVALUATION_PENDING");
    expect(generateJson).not.toHaveBeenCalled();
  });

  it("builds the report from saved feedback when the AI is unavailable", async () => {
    generateJson.mockRejectedValue(new ApiError(503, "AI_BUSY", "Busy"));
    const { sessionId } = await interviewWith([9, 3, 6]);
    expect((await call(postComplete, sessionId)).status).toBe(200);
    const { body } = await call(getReport, sessionId);
    expect(body).toMatchObject({
      overallScore: 6,
      strengths: ["Strength 1", "Strength 2", "Strength 3"],
      weakAreas: ["Give an example"], // repeated points appear once
    });
    expect(body.suggestions.join()).toContain("Question 2?"); // the lowest score
  });

  it("creates one report when two requests arrive at once, or when repeated", async () => {
    const { sessionId } = await interviewWith([9, 9, 9]);
    const [a, b] = await Promise.all([call(postComplete, sessionId), call(postComplete, sessionId)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toEqual(b.body);
    expect(await call(postComplete, sessionId)).toEqual(a);
    expect(await db.finalReport.count({ where: { sessionId } })).toBe(1);
  });

  it("saves nothing if an answer is added while the report is being written", async () => {
    const { sessionId, questionIds } = await interviewWith([9, "open"]);
    generateJson.mockImplementationOnce(async () => {
      await db.answer.create({ data: { questionId: questionIds[1], text: "Late answer" } });
      return reportText;
    });
    expect((await call(postComplete, sessionId, ended)).body.error.code).toBe("SESSION_CHANGED");
    expect(await findOwnedSession(sessionId, studentId)).toMatchObject({
      status: "IN_PROGRESS",
      finalReport: null,
    });
  });

  it("accepts nothing new after completion", async () => {
    const { sessionId, questionIds } = await interviewWith([9, "open"]);
    await call(postComplete, sessionId, ended);
    const answer = { questionId: questionIds[1], answerText: "Too late" };
    expect((await call(postAnswer, sessionId, answer)).body.error.code).toBe("SESSION_NOT_ACTIVE");
    expect((await call(postNext, sessionId)).body.error.code).toBe("SESSION_NOT_ACTIVE");
  });
});
