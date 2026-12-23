import "server-only";
import type { Decision } from "@/lib/adaptive";
import { getGemini } from "@/lib/gemini";
import { followUpPrompt, questionPrompt } from "@/lib/prompts";
import { questionsSchemaFor } from "@/lib/validation/ai-schemas";
import type { Difficulty } from "@/generated/prisma/enums";

export async function generateQuestions(request: {
  targetRole: string;
  skills: string[];
  difficulty: Difficulty;
  questionCount: number;
  previousQuestions: string[];
}) {
  const { questions } = await getGemini().generateJson({
    operation: "generate_questions",
    ...questionPrompt(request),
    schema: questionsSchemaFor(request),
    allowFallback: true,
  });
  return questions;
}

/** Writes one question that fits the adaptive engine's decision. */
export async function generateFollowUp(
  decision: Decision,
  context: Parameters<typeof followUpPrompt>[1],
) {
  const { questions } = await getGemini().generateJson({
    operation: "generate_follow_up",
    ...followUpPrompt(decision, context),
    // The schema allows only the skill and difficulty our rules chose.
    schema: questionsSchemaFor({
      skills: [decision.skill],
      difficulty: decision.difficulty,
      questionCount: 1,
      previousQuestions: context.previousQuestions,
    }),
    allowFallback: true,
  });
  return questions[0];
}
