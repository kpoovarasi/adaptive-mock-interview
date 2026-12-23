import { route } from "@/lib/api/route";
import { requireStudentId } from "@/lib/auth";
import { createNextQuestion } from "@/lib/services/interview";
import { sessionParamsSchema } from "@/lib/validation/schemas";

// The previous answer is looked up from the session, so no body is needed.
export const POST = route(async (request, params) => {
  const studentId = requireStudentId(request);
  const { sessionId } = sessionParamsSchema.parse(params);
  return createNextQuestion(sessionId, studentId);
});
