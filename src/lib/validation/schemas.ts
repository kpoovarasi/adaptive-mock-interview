import { z } from "zod";

// PostgreSQL cannot store the NUL character, so reject it here.
export const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1, "Required")
    .max(max)
    .refine((s) => !s.includes("\0"), "Contains an invalid character");

export const difficultySchema = z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"]);

export const createStudentSchema = z.object({
  name: text(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
});

export const createInterviewSchema = z.object({
  skills: z
    .array(text(50))
    .min(1)
    .max(15)
    .transform((skills) => [...new Set(skills)]),
  targetRole: text(100),
  difficulty: difficultySchema,
  questionLimit: z.int().min(1).max(15).default(5),
});

export const sessionParamsSchema = z.object({ sessionId: z.uuid() });

export const generateQuestionsSchema = z.object({
  questionCount: z.int().min(1).max(5).default(1),
});

export const submitAnswerSchema = z.object({
  questionId: z.uuid(),
  answerText: text(10_000),
});

export const completeInterviewSchema = z.object({
  completionReason: z.enum(["QUESTION_LIMIT_REACHED", "STUDENT_ENDED"]).optional(),
});
