import "server-only";
import { z } from "zod";
import { decideNext } from "@/lib/adaptive";
import { ApiError } from "@/lib/api/errors";
import { db } from "@/lib/db";
import { calculateAverages } from "@/lib/scoring";
import { evaluateSavedAnswer } from "./evaluation";
import { generateFollowUp, generateQuestions } from "./questions";
import { writeReport, type EvaluatedAnswer } from "./report";
import { getOwnedSession, lockOwnedSession } from "./sessions";

const conflict = (code: string, message: string) => new ApiError(409, code, message);

function requireInProgress(status: string) {
  if (status !== "IN_PROGRESS") {
    throw conflict("SESSION_NOT_ACTIVE", "This interview is not in progress.");
  }
}

function requireNotStarted(status: string) {
  if (status !== "NOT_STARTED") {
    throw conflict("SESSION_NOT_ACTIVE", "This interview can no longer be started.");
  }
}

/**
 * Creates the first question(s) and starts the interview. If questions already
 * exist they are returned, so repeating the request is harmless.
 */
export async function startQuestions(sessionId: string, studentId: string, questionCount: number) {
  const session = await getOwnedSession(sessionId, studentId);
  if (session.questions.length > 0) return session.questions;
  requireNotStarted(session.status);

  // Gemini can take seconds, so call it before the transaction. Holding a
  // database connection while waiting would block other students.
  const generated = await generateQuestions({
    targetRole: session.targetRole,
    skills: z.array(z.string()).parse(session.skills),
    difficulty: session.startingDifficulty,
    questionCount: Math.min(questionCount, session.questionLimit),
    previousQuestions: [],
  });

  return db.$transaction(async (tx) => {
    const { status } = await lockOwnedSession(tx, sessionId, studentId);
    // A simultaneous request may have finished first. If so, keep its questions.
    const existing = await tx.question.findMany({
      where: { sessionId },
      orderBy: { sequenceNumber: "asc" },
    });
    if (existing.length > 0) return existing;
    requireNotStarted(status);

    await tx.interviewSession.update({
      where: { id: sessionId },
      data: { status: "IN_PROGRESS", startedAt: new Date() },
    });
    const created = await tx.question.createManyAndReturn({
      data: generated.map((question, index) => ({
        sessionId,
        sequenceNumber: index + 1,
        ...question,
      })),
    });
    return created.sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  });
}

/** Saves an answer to the current question, or finds it if this is a retry. */
function saveAnswer(
  sessionId: string,
  studentId: string,
  input: { questionId: string; answerText: string },
) {
  return db.$transaction(async (tx) => {
    const session = await lockOwnedSession(tx, sessionId, studentId);
    const questions = await tx.question.findMany({
      where: { sessionId },
      orderBy: { sequenceNumber: "asc" },
      include: { answer: { include: { evaluation: true } } },
    });

    const question = questions.find((q) => q.id === input.questionId);
    if (!question) {
      throw new ApiError(404, "QUESTION_NOT_FOUND", "Question not found in this interview.");
    }
    if (question.answer) {
      // The same text again is a retry (e.g. a lost response), not a new answer.
      if (question.answer.text !== input.answerText) {
        throw conflict("ALREADY_ANSWERED", "This question has already been answered.");
      }
      return { session, question, ...question.answer };
    }
    requireInProgress(session.status);
    if (questions.find((q) => !q.answer)?.id !== question.id) {
      throw conflict("NOT_CURRENT_QUESTION", "Answer the current question first.");
    }

    const answer = await tx.answer.create({
      data: { questionId: question.id, text: input.answerText },
    });
    return { session, question, ...answer, evaluation: null };
  });
}

/**
 * Saves the answer, then scores it. The answer is stored before Gemini is
 * called, so an AI failure never loses it: sending it again retries the scoring.
 */
export async function submitAnswer(
  sessionId: string,
  studentId: string,
  input: { questionId: string; answerText: string },
) {
  const saved = await saveAnswer(sessionId, studentId, input);
  if (saved.evaluation) return { answerId: saved.id, evaluation: saved.evaluation };
  requireInProgress(saved.session.status);

  const result = await evaluateSavedAnswer(saved.id, {
    targetRole: saved.session.targetRole,
    skill: saved.question.skill,
    difficulty: saved.question.difficulty,
    question: saved.question.text,
    answer: saved.text,
  });
  return { answerId: saved.id, ...result };
}

/** Chooses and saves the next question, based on this session's own history. */
export async function createNextQuestion(sessionId: string, studentId: string) {
  const session = await getOwnedSession(sessionId, studentId);
  if (session.questions.length === 0) {
    // Nothing to adapt to yet, so this is the same as starting the interview.
    const [question] = await startQuestions(sessionId, studentId, 1);
    return { question, strategy: "INITIAL" as const };
  }
  requireInProgress(session.status);

  const history = session.questions.map((question) => {
    const { answer } = question;
    if (!answer) throw conflict("QUESTION_UNANSWERED", "Answer the current question first.");
    if (!answer.evaluation) {
      throw conflict("EVALUATION_PENDING", "Your last answer has not been scored yet.");
    }
    return { ...answer.evaluation, skill: question.skill, difficulty: question.difficulty, question, answer };
  });
  if (history.length >= session.questionLimit) {
    throw conflict("QUESTION_LIMIT_REACHED", "All questions are answered. Complete the interview.");
  }

  const last = history[history.length - 1];
  const decision = decideNext(
    {
      skills: z.array(z.string()).parse(session.skills),
      startingDifficulty: session.startingDifficulty,
    },
    history,
  );
  const generated = await generateFollowUp(decision, {
    targetRole: session.targetRole,
    previousQuestions: session.questions.map((q) => q.text),
    previousQuestion: last.question.text,
    previousAnswer: last.answer.text,
    improvementPoints: z.array(z.string()).parse(last.improvementPoints),
  });

  const sequenceNumber = history.length + 1;
  const question = await db.$transaction(async (tx) => {
    const { status } = await lockOwnedSession(tx, sessionId, studentId);
    // A simultaneous request may have saved this question first. If so, use it.
    const existing = await tx.question.findUnique({
      where: { sessionId_sequenceNumber: { sessionId, sequenceNumber } },
    });
    if (existing) return existing;
    requireInProgress(status);

    await tx.interviewSession.update({
      where: { id: sessionId },
      data: { currentDifficulty: decision.difficulty },
    });
    return tx.question.create({ data: { sessionId, sequenceNumber, ...generated } });
  });
  return { question, strategy: decision.strategy };
}

/**
 * Ends the interview and saves its report. If it is already completed the
 * existing report is returned, so repeating the request is harmless.
 */
export async function completeInterview(
  sessionId: string,
  studentId: string,
  completionReason?: "QUESTION_LIMIT_REACHED" | "STUDENT_ENDED",
) {
  const session = await getOwnedSession(sessionId, studentId);
  if (session.status === "COMPLETED" && session.finalReport) {
    return { status: session.status, reportId: session.finalReport.id };
  }
  requireInProgress(session.status);

  const answers = scoredAnswers(session);
  if (answers.length === 0) throw conflict("NO_ANSWERS", "Answer at least one question first.");
  if (answers.length < session.questionLimit && completionReason !== "STUDENT_ENDED") {
    throw conflict("INTERVIEW_NOT_FINISHED", "There are still questions left to answer.");
  }

  // Gemini can take seconds, so call it before the transaction.
  const report = await writeReport(session.targetRole, answers);

  return db.$transaction(async (tx) => {
    const { status } = await lockOwnedSession(tx, sessionId, studentId);
    const existing = await tx.finalReport.findUnique({ where: { sessionId } });
    if (existing) return { status, reportId: existing.id };
    requireInProgress(status);

    // Another tab may have added an answer while the report was being written.
    const answerCount = await tx.answer.count({ where: { question: { sessionId } } });
    if (answerCount !== answers.length) {
      throw conflict("SESSION_CHANGED", "A new answer was added. Please finish again.");
    }

    const { id: reportId } = await tx.finalReport.create({ data: { sessionId, ...report } });
    const updated = await tx.interviewSession.update({
      where: { id: sessionId },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    return { status: updated.status, reportId };
  });
}

/** This session's scored answers. An unanswered question is left out. */
function scoredAnswers(session: Awaited<ReturnType<typeof getOwnedSession>>): EvaluatedAnswer[] {
  const strings = z.array(z.string());
  return session.questions.flatMap(({ skill, difficulty, text, answer }) => {
    if (!answer) return [];
    const { evaluation } = answer;
    if (!evaluation) {
      throw conflict("EVALUATION_PENDING", "Your last answer has not been scored yet.");
    }
    const { correctnessScore, depthScore, relevanceScore, totalScore } = evaluation;
    return {
      skill,
      difficulty,
      question: text,
      correctnessScore,
      depthScore,
      relevanceScore,
      totalScore,
      strengths: strings.parse(evaluation.strengths),
      improvementPoints: strings.parse(evaluation.improvementPoints),
    };
  });
}

export async function getReport(sessionId: string, studentId: string) {
  const session = await getOwnedSession(sessionId, studentId);
  const report = session.finalReport;
  if (!report) {
    throw new ApiError(404, "REPORT_NOT_FOUND", "This interview has no report yet.");
  }
  const answers = scoredAnswers(session);
  return {
    reportId: report.id,
    sessionId,
    targetRole: session.targetRole,
    questionsAnswered: answers.length,
    overallScore: report.overallScore,
    averageScores: calculateAverages(answers),
    strengths: report.strengths,
    weakAreas: report.weakAreas,
    suggestions: report.suggestions,
    generatedAt: report.generatedAt,
  };
}
