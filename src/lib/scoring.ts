type Scores = { correctnessScore: number; depthScore: number; relevanceScore: number };

/** Average to one decimal place. */
function average(values: number[]) {
  const sum = values.reduce((total, value) => total + value, 0);
  return Math.round((sum / values.length) * 10) / 10;
}

/** One answer's total: the average of its three scores. */
export function calculateTotalScore(scores: Scores) {
  return average([scores.correctnessScore, scores.depthScore, scores.relevanceScore]);
}

/** The interview's overall score: the average of its answers' totals. */
export function calculateOverallScore(evaluations: { totalScore: number }[]) {
  return average(evaluations.map((e) => e.totalScore));
}

/** The average for each criterion across the interview. */
export function calculateAverages(evaluations: Scores[]) {
  return {
    correctness: average(evaluations.map((e) => e.correctnessScore)),
    depth: average(evaluations.map((e) => e.depthScore)),
    relevance: average(evaluations.map((e) => e.relevanceScore)),
  };
}
