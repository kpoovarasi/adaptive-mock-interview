import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { getReport } from "@/lib/services/interview";
import { sessionParamsSchema } from "@/lib/validation/schemas";

export const GET = route(async (request, params) => {
  const studentId = requireStudentId(request);
  const { sessionId } = sessionParamsSchema.parse(params);
  return NextResponse.json(await getReport(sessionId, studentId));
});
