import { NextResponse } from "next/server";
import { readBody, route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { startQuestions } from "@/lib/services/interview";
import { toQuestionView } from "@/lib/services/sessions";
import { generateQuestionsSchema, sessionParamsSchema } from "@/lib/validation/schemas";

export const POST = route(async (request, params) => {
  const studentId = requireStudentId(request);
  enforceRateLimit("ai", studentId);
  const { sessionId } = sessionParamsSchema.parse(params);
  const { questionCount } = await readBody(request, generateQuestionsSchema);
  const questions = await startQuestions(sessionId, studentId, questionCount);
  return NextResponse.json({ questions: questions.map(toQuestionView) });
});
