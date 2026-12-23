import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { getReport } from "@/lib/services/interview";
import { sessionParamsSchema } from "@/lib/validation/schemas";

export const GET = route(async (request, params) => {
  const studentId = requireStudentId(request);
  const { sessionId } = sessionParamsSchema.parse(params);
  const report = await getReport(sessionId, studentId);
  return NextResponse.json({
    reportId: report.id,
    sessionId: report.sessionId,
    overallScore: report.overallScore,
    strengths: report.strengths,
    weakAreas: report.weakAreas,
    suggestions: report.suggestions,
    generatedAt: report.generatedAt,
  });
});
