import "server-only";
import { ApiError } from "@/lib/api/errors";
import { db } from "@/lib/db";
import { getOwnedSession, lockOwnedSession } from "./sessions";

const conflict = (code: string, message: string) => new ApiError(409, code, message);

// Phases 6, 8 and 10 replace this with real Gemini-backed work.
const aiNotAvailable = () =>
  new ApiError(503, "AI_UNAVAILABLE", "AI features are not available yet.");

function requireInProgress(status: string) {
  if (status !== "IN_PROGRESS") {
    throw conflict("SESSION_NOT_ACTIVE", "This interview is not in progress.");
  }
}

/** Returns the existing questions, so repeating the request is harmless. */
export async function startQuestions(sessionId: string, studentId: string) {
  const session = await getOwnedSession(sessionId, studentId);
  if (session.questions.length > 0) return session.questions;
  if (session.status !== "NOT_STARTED") {
    throw conflict("SESSION_NOT_ACTIVE", "This interview can no longer be started.");
  }
  throw aiNotAvailable();
}

/** Saves an answer to the current question. Evaluation is added in Phase 7. */
export function submitAnswer(
  sessionId: string,
  studentId: string,
  input: { questionId: string; answerText: string },
) {
  return db.$transaction(async (tx) => {
    const session = await lockOwnedSession(tx, sessionId, studentId);
    const questions = await tx.question.findMany({
      where: { sessionId },
      orderBy: { sequenceNumber: "asc" },
      include: { answer: true },
    });

    const question = questions.find((q) => q.id === input.questionId);
    if (!question) {
      throw new ApiError(404, "QUESTION_NOT_FOUND", "Question not found in this interview.");
    }
    if (question.answer) {
      // The same text again is a retry (e.g. a lost response), not a new answer.
      if (question.answer.text === input.answerText) return question.answer;
      throw conflict("ALREADY_ANSWERED", "This question has already been answered.");
    }
    requireInProgress(session.status);
    if (questions.find((q) => !q.answer)?.id !== question.id) {
      throw conflict("NOT_CURRENT_QUESTION", "Answer the current question first.");
    }

    return tx.answer.create({
      data: { questionId: question.id, text: input.answerText },
    });
  });
}

export async function createNextQuestion(sessionId: string, studentId: string): Promise<never> {
  const session = await getOwnedSession(sessionId, studentId);
  requireInProgress(session.status);
  if (session.questions.some((q) => !q.answer)) {
    throw conflict("QUESTION_UNANSWERED", "Answer the current question first.");
  }
  if (session.questions.some((q) => !q.answer?.evaluation)) {
    throw conflict("EVALUATION_PENDING", "Your last answer is still being evaluated.");
  }
  if (session.questions.length >= session.questionLimit) {
    throw conflict("QUESTION_LIMIT_REACHED", "All questions are answered. Complete the interview.");
  }
  throw aiNotAvailable();
}

/** Returns the existing report if already completed, so retries are harmless. */
export async function completeInterview(sessionId: string, studentId: string) {
  const session = await getOwnedSession(sessionId, studentId);
  if (session.status === "COMPLETED" && session.finalReport) {
    return { status: session.status, reportId: session.finalReport.id };
  }
  requireInProgress(session.status);
  if (!session.questions.some((q) => q.answer)) {
    throw conflict("NO_ANSWERS", "Answer at least one question first.");
  }
  throw aiNotAvailable();
}

export async function getReport(sessionId: string, studentId: string) {
  const { finalReport } = await getOwnedSession(sessionId, studentId);
  if (!finalReport) {
    throw new ApiError(404, "REPORT_NOT_FOUND", "This interview has no report yet.");
  }
  return finalReport;
}
