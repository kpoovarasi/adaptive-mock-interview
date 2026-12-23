import { z } from "zod";
import type { Difficulty } from "@/generated/prisma/enums";
import { text } from "./schemas";

// What Gemini must return. These rules are sent to Gemini and then checked
// again on our server, because AI output cannot be trusted to follow them.

const score = z.int().min(0).max(10);

/** Ignores case, spacing and punctuation, but keeps symbols as in "C++" and "C#". */
const normalize = (s: string) => s.toLowerCase().replace(/[\s.,;:!?'"`()]+/g, " ").trim();

/** Builds the exact rules for one request: its skills, difficulty and count. */
export function questionsSchemaFor(request: {
  skills: string[];
  difficulty: Difficulty;
  questionCount: number;
  previousQuestions: string[];
}) {
  return z.object({
    questions: z
      .array(
        z.object({
          text: text(1_000),
          skill: z.enum(request.skills),
          difficulty: z.enum([request.difficulty]),
          questionType: z.enum(["CONCEPTUAL", "PRACTICAL", "SCENARIO"]),
        }),
      )
      .length(request.questionCount)
      .refine((questions) => {
        const all = [...request.previousQuestions, ...questions.map((q) => q.text)].map(normalize);
        return new Set(all).size === all.length;
      }, "Contains a repeated question"),
  });
}

/** There is no total here: the server calculates it from the three scores. */
export const generatedEvaluationSchema = z.object({
  correctnessScore: score,
  depthScore: score,
  relevanceScore: score,
  feedback: text(1_500),
  strengths: z.array(text(300)).max(5),
  improvementPoints: z.array(text(300)).max(5),
});

/** There is no score here: the server calculates it from the saved evaluations. */
export const generatedReportSchema = z.object({
  strengths: z.array(text(300)).max(5),
  weakAreas: z.array(text(300)).max(5),
  suggestions: z.array(text(400)).min(1).max(5),
});
