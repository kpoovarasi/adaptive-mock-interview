import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { createNextQuestion } from "@/lib/services/interview";
import { toQuestionView } from "@/lib/services/sessions";
import { sessionParamsSchema } from "@/lib/validation/schemas";

// The previous answer is looked up from the session, so no body is needed.
export const POST = route(async (request, params) => {
  const studentId = requireStudentId(request);
  enforceRateLimit("ai", studentId);
  const { sessionId } = sessionParamsSchema.parse(params);
  const { question, strategy } = await createNextQuestion(sessionId, studentId);
  return NextResponse.json({
    nextQuestion: toQuestionView(question),
    selectedDifficulty: question.difficulty,
    strategy,
  });
});
