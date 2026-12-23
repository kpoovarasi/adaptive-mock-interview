import "server-only";
import { ApiError, prismaCode } from "@/lib/api/errors";
import { db } from "@/lib/db";
import { getGemini } from "@/lib/gemini";
import { evaluationPrompt } from "@/lib/prompts";
import { calculateTotalScore } from "@/lib/scoring";
import { generatedEvaluationSchema } from "@/lib/validation/ai-schemas";

type EvaluationInput = Parameters<typeof evaluationPrompt>[0];

/** Asks Gemini for the three scores and adds the total ourselves. */
export async function scoreAnswer(input: EvaluationInput) {
  // No backup model here: one model grades every answer, so scores stay comparable.
  const result = await getGemini().generateJson({
    operation: "evaluate_answer",
    ...evaluationPrompt(input),
    schema: generatedEvaluationSchema,
  });
  return { ...result, totalScore: calculateTotalScore(result) };
}

/**
 * Scores a saved answer and stores the result. If the AI is unavailable the
 * answer stays saved and `evaluation` is null, so scoring can be retried.
 */
export async function evaluateSavedAnswer(answerId: string, input: EvaluationInput) {
  let scored;
  try {
    scored = await scoreAnswer(input);
  } catch (error) {
    if (error instanceof ApiError && error.status === 503) {
      return { evaluation: null, retryAfterSeconds: error.retryAfterSeconds };
    }
    throw error;
  }

  try {
    return { evaluation: await db.evaluation.create({ data: { answerId, ...scored } }) };
  } catch (error) {
    // A simultaneous request saved its evaluation first. Everyone gets that one.
    if (prismaCode(error) !== "P2002") throw error;
    return { evaluation: await db.evaluation.findUniqueOrThrow({ where: { answerId } }) };
  }
}
