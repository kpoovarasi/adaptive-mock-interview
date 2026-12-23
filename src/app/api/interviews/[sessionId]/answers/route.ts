import { NextResponse } from "next/server";
import { readBody, route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { submitAnswer } from "@/lib/services/interview";
import { sessionParamsSchema, submitAnswerSchema } from "@/lib/validation/schemas";

export const POST = route(async (request, params) => {
  const studentId = requireStudentId(request);
  const { sessionId } = sessionParamsSchema.parse(params);
  const input = await readBody(request, submitAnswerSchema);
  const answer = await submitAnswer(sessionId, studentId, input);
  // 202 Accepted: the answer is saved, the evaluation comes later.
  return NextResponse.json(
    { answerId: answer.id, evaluationStatus: "PENDING" },
    { status: 202 },
  );
});
