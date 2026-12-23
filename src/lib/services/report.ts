import "server-only";
import { ApiError } from "@/lib/api/errors";
import { getGemini } from "@/lib/gemini";
import { reportPrompt } from "@/lib/prompts";
import { calculateAverages, calculateOverallScore } from "@/lib/scoring";
import { generatedReportSchema } from "@/lib/validation/ai-schemas";

export type EvaluatedAnswer = {
  skill: string;
  difficulty: string;
  question: string;
  correctnessScore: number;
  depthScore: number;
  relevanceScore: number;
  totalScore: number;
  strengths: string[];
  improvementPoints: string[];
};

/** Builds the report. The score is always ours; Gemini only writes the text. */
export async function writeReport(targetRole: string, answers: EvaluatedAnswer[]) {
  const overallScore = calculateOverallScore(answers);
  try {
    const text = await getGemini().generateJson({
      operation: "write_report",
      ...reportPrompt({ targetRole, overallScore, answers }),
      schema: generatedReportSchema,
      allowFallback: true, // safe here, because this does not score anything
    });
    return { overallScore, ...text };
  } catch (error) {
    // Finishing must not depend on the AI, so use the saved feedback instead.
    if (!(error instanceof ApiError) || error.status !== 503) throw error;
    return { overallScore, ...reportFromFeedback(answers) };
  }
}

const ADVICE = {
  correctness: "Review the core facts of each topic, then explain them aloud without notes.",
  depth: "For every answer, add a reason, an example and a trade-off.",
  relevance: "Reread the question before answering, and answer it directly in your first sentence.",
};

/** A simpler report made only from feedback the student has already received. */
export function reportFromFeedback(answers: EvaluatedAnswer[]) {
  const collect = (lists: string[][]) => [...new Set(lists.flat())].slice(0, 5);
  const averages = calculateAverages(answers);
  const weakest = (["correctness", "depth", "relevance"] as const).reduce((a, b) =>
    averages[b] < averages[a] ? b : a,
  );
  const lowest = answers.reduce((a, b) => (b.totalScore < a.totalScore ? b : a));
  return {
    strengths: collect(answers.map((a) => a.strengths)),
    weakAreas: collect(answers.map((a) => a.improvementPoints)),
    suggestions: [
      ADVICE[weakest],
      `Practise more ${lowest.skill} questions, starting with: "${lowest.question}"`,
    ],
  };
}
