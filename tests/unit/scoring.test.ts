import { expect, it } from "vitest";
import { calculateAverages, calculateOverallScore, calculateTotalScore } from "@/lib/scoring";

it.each([
  [8, 6, 9, 7.7],
  [0, 0, 0, 0],
  [10, 10, 10, 10],
  [1, 0, 0, 0.3],
  [10, 0, 0, 3.3],
])("averages %i, %i and %i to %f", (correctnessScore, depthScore, relevanceScore, total) => {
  expect(calculateTotalScore({ correctnessScore, depthScore, relevanceScore })).toBe(total);
});

it("averages the totals for the overall score, and each criterion separately", () => {
  const answers = [
    { correctnessScore: 8, depthScore: 6, relevanceScore: 9, totalScore: 7.7 },
    { correctnessScore: 3, depthScore: 2, relevanceScore: 5, totalScore: 3.3 },
    { correctnessScore: 10, depthScore: 9, relevanceScore: 10, totalScore: 9.7 },
  ];
  expect(calculateOverallScore(answers)).toBe(6.9);
  expect(calculateAverages(answers)).toEqual({ correctness: 7, depth: 5.7, relevance: 8 });
});
