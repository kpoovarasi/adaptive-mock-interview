import { expect, it } from "vitest";
import { getGemini } from "@/lib/gemini";
import { generatedEvaluationSchema, generatedQuestionsSchema } from "@/lib/validation/ai-schemas";

// Calls the real Gemini API and uses a little quota. Run with: npm run test:live

it("generates a question", async () => {
  const { questions } = await getGemini().generateJson({
    operation: "live_question",
    instructions: "You write job interview questions.",
    input: "Write 1 BEGINNER question about Python for a Python Developer.",
    schema: generatedQuestionsSchema,
  });
  console.log(questions);
  expect(questions[0].difficulty).toBe("BEGINNER");
});

it("scores a good answer above a wrong one", async () => {
  const evaluate = (answer: string) =>
    getGemini().generateJson({
      operation: "live_evaluation",
      instructions: "You grade interview answers. Score each criterion from 0 to 10.",
      input: `Question: What is a Python tuple?\nAnswer: ${answer}`,
      schema: generatedEvaluationSchema,
    });
  const [good, wrong] = await Promise.all([
    evaluate("An ordered, immutable sequence. For example (1, 2) can be a dict key."),
    evaluate("A tuple is a kind of web server."),
  ]);
  console.log({ good, wrong });
  expect(good.correctnessScore).toBeGreaterThan(wrong.correctnessScore);
});
