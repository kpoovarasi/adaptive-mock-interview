import type { Difficulty } from "@/generated/prisma/enums";

// The adaptive rules. This file makes every decision; Gemini only writes a
// question that fits. Explained in the README.

export const STRONG_SCORE = 7.5; // this total or higher is a strong answer
export const WEAK_SCORE = 4; // a total below this is a weak answer
export const MAX_WEAK_IN_A_ROW = 2; // on one skill, before moving on
export const MAX_SAME_SKILL_IN_A_ROW = 3; // so every skill gets a turn

const LEVELS: Difficulty[] = ["BEGINNER", "INTERMEDIATE", "ADVANCED"];

export type ScoredQuestion = {
  skill: string;
  difficulty: Difficulty;
  correctnessScore: number;
  depthScore: number;
  relevanceScore: number;
  totalScore: number;
};

export type WeakArea = "CORRECTNESS" | "DEPTH" | "RELEVANCE";

export type Decision = {
  strategy: "INITIAL" | "DEEPER" | "FOCUSED" | "SIMPLER" | "NEW_TOPIC";
  skill: string;
  difficulty: Difficulty;
  weakArea?: WeakArea; // only for FOCUSED
};

/** Chooses what to ask next. `history` is this session's questions, oldest first. */
export function decideNext(
  session: { skills: string[]; startingDifficulty: Difficulty },
  history: ScoredQuestion[],
): Decision {
  const last = history.at(-1);
  if (!last) {
    return {
      strategy: "INITIAL",
      skill: session.skills[0],
      difficulty: session.startingDifficulty,
    };
  }

  const isStrong = last.totalScore >= STRONG_SCORE;
  const isWeak = last.totalScore < WEAK_SCORE;
  const difficulty = moveLevel(last.difficulty, isStrong ? 1 : isWeak ? -1 : 0);

  const streak = latestStreak(history, last.skill);
  const recent = streak.slice(-MAX_WEAK_IN_A_ROW);
  const stuck =
    recent.length === MAX_WEAK_IN_A_ROW && recent.every((q) => q.totalScore < WEAK_SCORE);
  const otherSkill = leastAskedSkill(session.skills, history, last.skill);

  if (stuck || (streak.length >= MAX_SAME_SKILL_IN_A_ROW && otherSkill)) {
    // With only one skill, stay on it but ask about a different topic.
    return { strategy: "NEW_TOPIC", skill: otherSkill ?? last.skill, difficulty };
  }
  if (isStrong) return { strategy: "DEEPER", skill: last.skill, difficulty };
  if (isWeak) return { strategy: "SIMPLER", skill: last.skill, difficulty };
  return { strategy: "FOCUSED", skill: last.skill, difficulty, weakArea: weakestArea(last) };
}

function moveLevel(level: Difficulty, change: number): Difficulty {
  const index = LEVELS.indexOf(level) + change;
  return LEVELS[Math.min(Math.max(index, 0), LEVELS.length - 1)];
}

/** The most recent questions in a row that were about `skill`. */
function latestStreak(history: ScoredQuestion[], skill: string) {
  return history.slice(history.findLastIndex((q) => q.skill !== skill) + 1);
}

/** Ties go to the skill the student listed first. */
function leastAskedSkill(skills: string[], history: ScoredQuestion[], except: string) {
  const timesAsked = (skill: string) => history.filter((q) => q.skill === skill).length;
  return skills
    .filter((skill) => skill !== except)
    .sort((a, b) => timesAsked(a) - timesAsked(b))
    .at(0);
}

/** Ties go to correctness first, then depth. */
function weakestArea(q: ScoredQuestion): WeakArea {
  const lowest = Math.min(q.correctnessScore, q.depthScore, q.relevanceScore);
  if (q.correctnessScore === lowest) return "CORRECTNESS";
  return q.depthScore === lowest ? "DEPTH" : "RELEVANCE";
}
