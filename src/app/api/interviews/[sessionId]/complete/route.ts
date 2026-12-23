import { NextResponse } from "next/server";
import { readBody, route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { completeInterview } from "@/lib/services/interview";
import { completeInterviewSchema, sessionParamsSchema } from "@/lib/validation/schemas";

export const POST = route(async (request, params) => {
  const studentId = requireStudentId(request);
  enforceRateLimit("ai", studentId);
  const { sessionId } = sessionParamsSchema.parse(params);
  const { completionReason } = await readBody(request, completeInterviewSchema);
  return NextResponse.json(await completeInterview(sessionId, studentId, completionReason));
});
