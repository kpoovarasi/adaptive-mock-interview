import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { POST } from "@/app/api/interviews/[sessionId]/next-question/route";
import { ApiError } from "@/lib/api/errors";
import { COOKIE_NAME, createToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { createSession, findOwnedSession } from "@/lib/services/sessions";

// Replaces Gemini. Replies still go through the real schema for the request.
const generateJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/gemini", () => ({ getGemini: () => ({ generateJson }) }));

type GeminiRequest = { instructions: string; input: string; schema: z.ZodType };
let counter = 0;
const writeQuestion = async ({ input, schema }: GeminiRequest) => {
  const { skill, skills, difficulty } = JSON.parse(input);
  return schema.parse({
    questions: [
      {
        text: `Follow-up ${++counter}?`,
        skill: skill ?? skills[0],
        difficulty,
        questionType: "CONCEPTUAL",
      },
    ],
  });
};
const sentToGemini = () => {
  const request: GeminiRequest = generateJson.mock.lastCall?.[0];
  return { instructions: request.instructions, input: JSON.parse(request.input) };
};

const run = randomUUID();
let alice: string;
let bob: string;

beforeAll(async () => {
  const make = async (name: string) =>
    (await db.student.create({ data: { name, email: `next-${name}-${run}@example.com` } })).id;
  [alice, bob] = [await make("alice"), await make("bob")];
});

afterAll(async () => {
  await db.student.deleteMany({ where: { id: { in: [alice, bob] } } });
  await db.$disconnect();
});

beforeEach(() => {
  generateJson.mockReset().mockImplementation(writeQuestion);
});

async function addAnswered(sessionId: string, sequenceNumber: number, score: number) {
  const question = await db.question.create({
    data: {
      sessionId,
      sequenceNumber,
      text: `Question ${sequenceNumber}?`,
      skill: "Python",
      difficulty: "INTERMEDIATE",
      questionType: "CONCEPTUAL",
      answer: { create: { text: `Answer scoring ${score}` } },
    },
    include: { answer: true },
  });
  await db.evaluation.create({
    data: {
      answerId: question.answer!.id,
      correctnessScore: score,
      depthScore: score,
      relevanceScore: score,
      totalScore: score,
      feedback: "Feedback",
      strengths: [],
      improvementPoints: ["Give an example"],
    },
  });
}

/** An interview whose questions so far were answered with these total scores. */
async function interviewWith(scores: number[], studentId = alice, questionLimit = 5) {
  const { id } = await createSession({
    studentId,
    targetRole: "Python Developer",
    skills: ["Python", "SQL"],
    difficulty: "INTERMEDIATE",
    questionLimit,
  });
  if (scores.length > 0) {
    await db.interviewSession.update({ where: { id }, data: { status: "IN_PROGRESS" } });
  }
  for (const [index, score] of scores.entries()) await addAnswered(id, index + 1, score);
  return id;
}

async function next(sessionId: string, as = alice) {
  const request = new NextRequest("http://localhost/api/test", {
    method: "POST",
    headers: { cookie: `${COOKIE_NAME}=${createToken(as)}` },
  });
  const response = await POST(request, { params: Promise.resolve({ sessionId }) });
  return { status: response.status, body: await response.json() };
}

describe("POST next-question", () => {
  it.each([
    ["strong", 9, "DEEPER", "ADVANCED", /strong\. Go deeper/],
    ["mixed", 6, "FOCUSED", "INTERMEDIATE", /partly right/],
    ["weak", 2, "SIMPLER", "BEGINNER", /weak\. Ask a simpler/],
  ])("%s answer: %d leads to %s at %s, saved in the session", async (_n, score, strategy, difficulty, text) => {
    const sessionId = await interviewWith([score]);
    const result = await next(sessionId);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      strategy,
      selectedDifficulty: difficulty,
      nextQuestion: { sequenceNumber: 2, difficulty, skill: "Python" },
    });

    expect(sentToGemini().instructions).toMatch(text);
    expect(sentToGemini().input).toMatchObject({
      previousQuestion: "Question 1?",
      previousAnswer: `Answer scoring ${score}`,
      previousQuestions: ["Question 1?"],
      improvementPoints: ["Give an example"],
    });

    const session = await findOwnedSession(sessionId, alice);
    expect(session).toMatchObject({ currentDifficulty: difficulty, startingDifficulty: "INTERMEDIATE" });
    expect(session?.questions[1].id).toBe(result.body.nextQuestion.id);
  });

  it("moves to the other skill after two weak answers, without the old answer", async () => {
    const result = await next(await interviewWith([2, 1]));
    expect(result.body).toMatchObject({ strategy: "NEW_TOPIC", nextQuestion: { skill: "SQL" } });
    expect(sentToGemini().input.previousAnswer).toBeUndefined();
  });

  it("keeps two students' interviews separate, even at the same moment", async () => {
    const [a, b] = [await interviewWith([9], alice), await interviewWith([1], bob)];
    const [forAlice, forBob] = await Promise.all([next(a, alice), next(b, bob)]);
    expect(forAlice.body.strategy).toBe("DEEPER");
    expect(forBob.body.strategy).toBe("SIMPLER");
    expect(await db.question.count({ where: { sessionId: a } })).toBe(2);
    expect(await db.question.count({ where: { sessionId: b } })).toBe(2);
  });

  it("starts the interview when there is no previous answer", async () => {
    const sessionId = await interviewWith([]);
    const result = await next(sessionId);
    expect(result.body).toMatchObject({
      strategy: "INITIAL",
      selectedDifficulty: "INTERMEDIATE",
      nextQuestion: { sequenceNumber: 1 },
    });
    expect((await findOwnedSession(sessionId, alice))?.status).toBe("IN_PROGRESS");
  });

  it("generates nothing once the question limit is reached", async () => {
    const result = await next(await interviewWith([9, 9], alice, 2));
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe("QUESTION_LIMIT_REACHED");
    expect(generateJson).not.toHaveBeenCalled();
  });

  it("creates one question when two requests arrive at once", async () => {
    const sessionId = await interviewWith([9]);
    const [a, b] = await Promise.all([next(sessionId), next(sessionId)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.nextQuestion).toEqual(b.body.nextQuestion);
    expect(await db.question.count({ where: { sessionId } })).toBe(2);
  });

  it("changes nothing if Gemini fails, so the student can try again", async () => {
    const sessionId = await interviewWith([9]);
    generateJson.mockRejectedValueOnce(new ApiError(503, "AI_BUSY", "Busy", undefined, 5));
    expect((await next(sessionId)).body.error.code).toBe("AI_BUSY");
    const session = await findOwnedSession(sessionId, alice);
    expect(session?.currentDifficulty).toBe("INTERMEDIATE");
    expect(session?.questions).toHaveLength(1);
    expect((await next(sessionId)).status).toBe(200);
  });
});
