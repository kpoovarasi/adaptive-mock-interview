import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createSession, findOwnedSession } from "@/lib/services/sessions";

const run = randomUUID(); // makes this run's emails unique
let alice: string;
let bob: string;

const newSession = (studentId: string) =>
  createSession({
    studentId,
    targetRole: "Python Developer",
    skills: ["Python", "SQL"],
    difficulty: "BEGINNER",
  });

const newQuestion = (sessionId: string, sequenceNumber = 1) =>
  db.question.create({
    data: {
      sessionId,
      sequenceNumber,
      text: "What is Python?",
      skill: "Python",
      difficulty: "BEGINNER",
      questionType: "CONCEPTUAL",
    },
  });

const newEvaluation = (answerId: string, correctnessScore = 8) =>
  db.evaluation.create({
    data: {
      answerId,
      correctnessScore,
      depthScore: 6,
      relevanceScore: 9,
      totalScore: 7.7,
      feedback: "Add an example.",
      strengths: ["Correct definition"],
      improvementPoints: ["Give an example"],
    },
  });

const newReport = (sessionId: string) =>
  db.finalReport.create({
    data: {
      sessionId,
      overallScore: 7.7,
      strengths: [],
      weakAreas: [],
      suggestions: [],
    },
  });

beforeAll(async () => {
  const make = (name: string) =>
    db.student.create({ data: { name, email: `${name}-${run}@example.com` } });
  alice = (await make("alice")).id;
  bob = (await make("bob")).id;
});

afterAll(async () => {
  // Deleting a student also deletes their sessions and everything inside.
  await db.student.deleteMany({ where: { email: { endsWith: `-${run}@example.com` } } });
  await db.$disconnect();
});

describe("sessions", () => {
  it("creates and retrieves a session with its history", async () => {
    const session = await newSession(alice);
    const question = await newQuestion(session.id);
    const answer = await db.answer.create({
      data: { questionId: question.id, text: "A language" },
    });
    await newEvaluation(answer.id);

    const found = await findOwnedSession(session.id, alice);
    expect(found?.status).toBe("NOT_STARTED");
    expect(found?.currentDifficulty).toBe("BEGINNER");
    expect(found?.skills).toEqual(["Python", "SQL"]);
    expect(found?.questions[0].answer?.evaluation?.totalScore).toBe(7.7);
  });

  it("hides a session from other students", async () => {
    const session = await newSession(alice);
    expect(await findOwnedSession(session.id, bob)).toBeNull();
  });

  it("keeps two students' questions separate", async () => {
    const [a, b] = [await newSession(alice), await newSession(bob)];
    const question = await newQuestion(a.id);
    await newQuestion(b.id); // same number is fine in a different session

    const found = await findOwnedSession(a.id, alice);
    expect(found?.questions.map((q) => q.id)).toEqual([question.id]);
  });
});

describe("database rules", () => {
  it("rejects a duplicate email", async () => {
    await expect(
      db.student.create({ data: { name: "copy", email: `alice-${run}@example.com` } }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("allows only one of two simultaneous questions with the same number", async () => {
    const session = await newSession(alice);
    const results = await Promise.allSettled([
      newQuestion(session.id),
      newQuestion(session.id),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "P2002" },
    });
  });

  it("allows one answer per question, one evaluation per answer, one report per session", async () => {
    const session = await newSession(alice);
    const question = await newQuestion(session.id);
    const data = { questionId: question.id, text: "A language" };
    const answer = await db.answer.create({ data });
    await newEvaluation(answer.id);
    await newReport(session.id);

    await expect(db.answer.create({ data })).rejects.toMatchObject({ code: "P2002" });
    await expect(newEvaluation(answer.id)).rejects.toMatchObject({ code: "P2002" });
    await expect(newReport(session.id)).rejects.toMatchObject({ code: "P2002" });
  });

  it("rejects records whose parent does not exist", async () => {
    await expect(newSession(randomUUID())).rejects.toMatchObject({ code: "P2003" });
    await expect(newQuestion(randomUUID())).rejects.toMatchObject({ code: "P2003" });
  });

  it.each([-1, 11, NaN])("rejects a score of %s", async (score) => {
    const session = await newSession(alice);
    const question = await newQuestion(session.id);
    const answer = await db.answer.create({
      data: { questionId: question.id, text: "A language" },
    });
    await expect(newEvaluation(answer.id, score)).rejects.toThrow();
    expect(await db.evaluation.count({ where: { answerId: answer.id } })).toBe(0);
  });

  it("undoes the whole transaction when one step fails", async () => {
    const session = await newSession(alice);
    await expect(
      db.$transaction(async (tx) => {
        await tx.interviewSession.update({
          where: { id: session.id },
          data: { status: "IN_PROGRESS" },
        });
        throw new Error("simulated failure");
      }),
    ).rejects.toThrow("simulated failure");
    expect((await findOwnedSession(session.id, alice))?.status).toBe("NOT_STARTED");
  });

  it("has the expected lookup indexes", async () => {
    const rows = await db.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`;
    expect(rows.map((r) => r.indexname)).toEqual(
      expect.arrayContaining([
        "Student_email_key",
        "InterviewSession_studentId_status_idx",
        "Question_sessionId_sequenceNumber_key",
      ]),
    );
  });
});
