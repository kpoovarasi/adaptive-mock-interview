import { NextResponse } from "next/server";
import { prismaCode } from "@/lib/api/errors";
import { readBody, route } from "@/lib/api/route";
import { requireStudentId, unauthenticated } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { createSession } from "@/lib/services/sessions";
import { createInterviewSchema } from "@/lib/validation/schemas";

export const POST = route(async (request) => {
  const studentId = requireStudentId(request);
  enforceRateLimit("interview", studentId);
  const input = await readBody(request, createInterviewSchema);
  try {
    const session = await createSession({ studentId, ...input });
    return NextResponse.json(
      { sessionId: session.id, status: session.status },
      { status: 201 },
    );
  } catch (error) {
    // The cookie is valid but its student has since been deleted.
    if (prismaCode(error) === "P2003") throw unauthenticated();
    throw error;
  }
});
