import { z } from "zod";
import { difficultySchema, text } from "./schemas";

// What Gemini must return. These rules are sent to Gemini and then checked
// again on our server, because AI output cannot be trusted to follow them.

const score = z.number().min(0).max(10);

export const generatedQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        text: text(1_000),
        skill: text(50),
        difficulty: difficultySchema,
        questionType: z.enum(["CONCEPTUAL", "PRACTICAL", "SCENARIO"]),
      }),
    )
    .min(1)
    .max(5),
});

/** There is no total here: the server calculates it from the three scores. */
export const generatedEvaluationSchema = z.object({
  correctnessScore: score,
  depthScore: score,
  relevanceScore: score,
  feedback: text(1_500),
  strengths: z.array(text(300)).max(5),
  improvementPoints: z.array(text(300)).max(5),
});
