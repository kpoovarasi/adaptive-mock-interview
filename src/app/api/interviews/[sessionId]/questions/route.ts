import { NextResponse } from "next/server";
import { readBody, route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { startQuestions } from "@/lib/services/interview";
import { toQuestionView } from "@/lib/services/sessions";
import { generateQuestionsSchema, sessionParamsSchema } from "@/lib/validation/schemas";

export const POST = route(async (request, params) => {
  const studentId = requireStudentId(request);
  const { sessionId } = sessionParamsSchema.parse(params);
  await readBody(request, generateQuestionsSchema); // questionCount is used from Phase 6
  const questions = await startQuestions(sessionId, studentId);
  return NextResponse.json({ questions: questions.map(toQuestionView) });
});
