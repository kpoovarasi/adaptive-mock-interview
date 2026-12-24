import "server-only";
import { sessionNotFound } from "@/lib/api/errors";
import { db } from "@/lib/db";
import type { Evaluation, Prisma } from "@/generated/prisma/client";
import type { Difficulty } from "@/generated/prisma/enums";

export function createSession(input: {
  studentId: string;
  targetRole: string;
  skills: string[];
  difficulty: Difficulty;
  questionLimit?: number;
}) {
  return db.interviewSession.create({
    data: {
      studentId: input.studentId,
      targetRole: input.targetRole,
      skills: input.skills,
      startingDifficulty: input.difficulty,
      currentDifficulty: input.difficulty,
      questionLimit: input.questionLimit,
    },
  });
}

const sessionHistory = {
  questions: {
    orderBy: { sequenceNumber: "asc" },
    include: { answer: { include: { evaluation: true } } },
  },
  finalReport: true,
} satisfies Prisma.InterviewSessionInclude;

type SessionWithHistory = Prisma.InterviewSessionGetPayload<{
  include: typeof sessionHistory;
}>;

/**
 * Always load sessions through this function. It matches on the session AND its
 * owner, so another student's session comes back as null.
 */
export function findOwnedSession(sessionId: string, studentId: string) {
  return db.interviewSession.findFirst({
    where: { id: sessionId, studentId },
    include: sessionHistory,
  });
}

/** Same as findOwnedSession, but responds with 404 when there is no match. */
export async function getOwnedSession(sessionId: string, studentId: string) {
  const session = await findOwnedSession(sessionId, studentId);
  if (!session) throw sessionNotFound();
  return session;
}

/**
 * Locks the session row until the transaction ends, so two requests that change
 * the same session run one after the other. Other sessions are not affected.
 */
export async function lockOwnedSession(
  tx: Prisma.TransactionClient,
  sessionId: string,
  studentId: string,
) {
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "InterviewSession"
    WHERE id = ${sessionId}::uuid AND "studentId" = ${studentId}::uuid
    FOR UPDATE`;
  if (rows.length === 0) throw sessionNotFound();
  return tx.interviewSession.findUniqueOrThrow({ where: { id: sessionId } });
}

type QuestionRow = SessionWithHistory["questions"][number];

export function toQuestionView(question: Omit<QuestionRow, "answer">) {
  const { id, sequenceNumber, text, skill, difficulty, questionType } = question;
  return { id, sequenceNumber, text, skill, difficulty, questionType };
}

export function toEvaluationView(evaluation: Evaluation) {
  return {
    correctnessScore: evaluation.correctnessScore,
    depthScore: evaluation.depthScore,
    relevanceScore: evaluation.relevanceScore,
    totalScore: evaluation.totalScore,
    feedback: evaluation.feedback,
    strengths: evaluation.strengths,
    improvementPoints: evaluation.improvementPoints,
  };
}

function toAnswerView({ id, text, submittedAt, evaluation }: NonNullable<QuestionRow["answer"]>) {
  return {
    id,
    text,
    submittedAt,
    evaluationStatus: evaluation ? ("COMPLETED" as const) : ("PENDING" as const),
    evaluation: evaluation && toEvaluationView(evaluation),
  };
}

/** Lists exactly which fields the browser receives. */
export function toSessionView(session: SessionWithHistory) {
  return {
    sessionId: session.id,
    status: session.status,
    targetRole: session.targetRole,
    skills: session.skills,
    startingDifficulty: session.startingDifficulty,
    currentDifficulty: session.currentDifficulty,
    startedAt: session.startedAt,
    completedAt: session.completedAt,
    reportId: session.finalReport?.id ?? null,
    progress: {
      answered: session.questions.filter((q) => q.answer).length,
      questionLimit: session.questionLimit,
      currentQuestionId: session.questions.find((q) => !q.answer)?.id ?? null,
    },
    questions: session.questions.map((q) => ({
      ...toQuestionView(q),
      answer: q.answer && toAnswerView(q.answer),
    })),
  };
}
