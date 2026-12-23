import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { getOwnedSession, toSessionView } from "@/lib/services/sessions";
import { sessionParamsSchema } from "@/lib/validation/schemas";

export const GET = route(async (request, params) => {
  const studentId = requireStudentId(request);
  const { sessionId } = sessionParamsSchema.parse(params);
  return NextResponse.json(toSessionView(await getOwnedSession(sessionId, studentId)));
});
