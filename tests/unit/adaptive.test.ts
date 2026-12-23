import { describe, expect, it } from "vitest";
import { decideNext, type ScoredQuestion } from "@/lib/adaptive";
import type { Difficulty } from "@/generated/prisma/enums";

const session = { skills: ["Python", "SQL", "Git"], startingDifficulty: "INTERMEDIATE" as const };

const scored = (
  totalScore: number,
  difficulty: Difficulty = "INTERMEDIATE",
  extra: Partial<ScoredQuestion> = {},
): ScoredQuestion => ({
  skill: "Python",
  difficulty,
  correctnessScore: totalScore,
  depthScore: totalScore,
  relevanceScore: totalScore,
  totalScore,
  ...extra,
});

describe("decideNext", () => {
  it("follows the initial path when there is no previous answer", () => {
    expect(decideNext(session, [])).toMatchObject({
      strategy: "INITIAL",
      difficulty: "INTERMEDIATE",
    });
  });

  it.each<[number, string, Difficulty]>([
    [10, "DEEPER", "ADVANCED"],
    [7.5, "DEEPER", "ADVANCED"],
    [7.4, "FOCUSED", "INTERMEDIATE"],
    [4, "FOCUSED", "INTERMEDIATE"],
    [3.9, "SIMPLER", "BEGINNER"],
    [0, "SIMPLER", "BEGINNER"],
  ])("total %d leads to %s at %s on the same skill", (total, strategy, difficulty) => {
    expect(decideNext(session, [scored(total)])).toMatchObject({
      strategy,
      difficulty,
      skill: "Python",
    });
  });

  it("stays within the lowest and highest difficulty", () => {
    expect(decideNext(session, [scored(9, "ADVANCED")]).difficulty).toBe("ADVANCED");
    expect(decideNext(session, [scored(1, "BEGINNER")]).difficulty).toBe("BEGINNER");
  });

  it.each([
    [{ correctnessScore: 3, depthScore: 6, relevanceScore: 8 }, "CORRECTNESS"],
    [{ correctnessScore: 8, depthScore: 4, relevanceScore: 8 }, "DEPTH"],
    [{ correctnessScore: 8, depthScore: 6, relevanceScore: 3 }, "RELEVANCE"],
    [{ correctnessScore: 5, depthScore: 5, relevanceScore: 5 }, "CORRECTNESS"],
  ])("a mixed answer with %o targets %s", (scores, weakArea) => {
    expect(decideNext(session, [scored(6, "BEGINNER", scores)]).weakArea).toBe(weakArea);
  });

  it("moves to another skill after two weak answers in a row", () => {
    const history = [scored(2), scored(3, "BEGINNER")];
    expect(decideNext(session, history)).toMatchObject({ strategy: "NEW_TOPIC", skill: "SQL" });
  });

  it("does not count weak answers that are separated or on different skills", () => {
    expect(decideNext(session, [scored(2), scored(5), scored(2)]).skill).not.toBe("Python"); // 3 in a row
    expect(decideNext(session, [scored(2, "BEGINNER", { skill: "Git" }), scored(2)])).toMatchObject({
      strategy: "SIMPLER",
      skill: "Python",
    });
  });

  it("moves on after three questions on one skill, still adjusting the difficulty", () => {
    const history = [scored(8, "BEGINNER"), scored(8), scored(5, "ADVANCED")];
    expect(decideNext(session, history)).toMatchObject({
      strategy: "NEW_TOPIC",
      skill: "SQL",
      difficulty: "ADVANCED",
    });
  });

  it("picks the skill asked about least", () => {
    const history = [scored(5, "BEGINNER", { skill: "SQL" }), scored(1), scored(1)];
    expect(decideNext(session, history).skill).toBe("Git");
  });

  it("changes topic but not skill when there is only one skill", () => {
    const one = { ...session, skills: ["Python"] };
    expect(decideNext(one, [scored(1), scored(1)])).toMatchObject({
      strategy: "NEW_TOPIC",
      skill: "Python",
    });
    expect(decideNext(one, [scored(9), scored(9), scored(9)]).strategy).toBe("DEEPER");
  });
});
