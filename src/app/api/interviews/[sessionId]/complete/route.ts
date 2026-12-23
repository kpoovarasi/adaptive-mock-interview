import { NextResponse } from "next/server";
import { readBody, route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { completeInterview } from "@/lib/services/interview";
import { completeInterviewSchema, sessionParamsSchema } from "@/lib/validation/schemas";

export const POST = route(async (request, params) => {
  const studentId = requireStudentId(request);
  const { sessionId } = sessionParamsSchema.parse(params);
  await readBody(request, completeInterviewSchema);
  return NextResponse.json(await completeInterview(sessionId, studentId));
});
