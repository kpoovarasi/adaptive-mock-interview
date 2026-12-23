import { NextResponse } from "next/server";
import { readBody, route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { submitAnswer } from "@/lib/services/interview";
import { toEvaluationView } from "@/lib/services/sessions";
import { sessionParamsSchema, submitAnswerSchema } from "@/lib/validation/schemas";

export const POST = route(async (request, params) => {
  const studentId = requireStudentId(request);
  enforceRateLimit("ai", studentId);
  const { sessionId } = sessionParamsSchema.parse(params);
  const input = await readBody(request, submitAnswerSchema);
  const result = await submitAnswer(sessionId, studentId, input);
  const { answerId, evaluation } = result;

  if (evaluation) {
    return NextResponse.json({
      answerId,
      evaluationStatus: "COMPLETED",
      evaluation: toEvaluationView(evaluation),
    });
  }
  // 202 Accepted: the answer is saved but not scored. Send it again to retry.
  const seconds = ("retryAfterSeconds" in result && result.retryAfterSeconds) || 30;
  return NextResponse.json(
    { answerId, evaluationStatus: "PENDING", evaluation: null },
    { status: 202, headers: { "retry-after": String(seconds) } },
  );
});
