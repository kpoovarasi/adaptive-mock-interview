// The JSON shapes the browser receives. Documented in docs/API.md.

export type Difficulty = "BEGINNER" | "INTERMEDIATE" | "ADVANCED";

export type Evaluation = {
  correctnessScore: number;
  depthScore: number;
  relevanceScore: number;
  totalScore: number;
  feedback: string;
  strengths: string[];
  improvementPoints: string[];
};

export type EvaluationStatus = "PENDING" | "COMPLETED";

export type Answer = {
  id: string;
  text: string;
  evaluationStatus: EvaluationStatus;
  evaluation: Evaluation | null; // null while scoring is pending
};

export type Question = {
  id: string;
  sequenceNumber: number;
  text: string;
  skill: string;
  difficulty: Difficulty;
  answer: Answer | null;
};

export type InterviewSession = {
  sessionId: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "FAILED";
  targetRole: string;
  progress: { answered: number; questionLimit: number };
  questions: Question[];
};

export type Report = {
  sessionId: string;
  targetRole: string;
  questionsAnswered: number;
  overallScore: number;
  averageScores: { correctness: number; depth: number; relevance: number };
  strengths: string[];
  weakAreas: string[];
  suggestions: string[];
};

export type AnswerResult = {
  answerId: string;
  evaluationStatus: EvaluationStatus;
  evaluation: Evaluation | null;
};
