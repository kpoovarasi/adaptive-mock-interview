import type { Evaluation } from "@/types/api";

export function ScoreRow({ label, score }: { label: string; score: number }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr_2rem] items-center gap-3">
      <dt>{label}</dt>
      <dd className="contents">
        <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-current/15">
          <span
            className="block h-full rounded-full bg-current"
            style={{ width: `${score * 10}%` }}
          />
        </span>
        <span className="text-right font-semibold tabular-nums">
          {score}
          <span className="sr-only"> out of 10</span>
        </span>
      </dd>
    </div>
  );
}

export function EvaluationView({ evaluation }: { evaluation: Evaluation }) {
  return (
    <div className="grid gap-8 rounded-xl bg-mist p-6 sm:p-8">
      <div className="grid gap-x-10 gap-y-6 sm:grid-cols-[auto_1fr] sm:items-center">
        <p className="text-forest">
          <span className="font-display text-6xl font-bold tabular-nums">
            {evaluation.totalScore}
          </span>
          <span className="text-lg"> / 10</span>
          <span className="block font-medium">Total score</span>
        </p>
        <dl className="grid gap-3 text-forest">
          <ScoreRow label="Correctness" score={evaluation.correctnessScore} />
          <ScoreRow label="Depth" score={evaluation.depthScore} />
          <ScoreRow label="Relevance" score={evaluation.relevanceScore} />
        </dl>
      </div>

      <p className="max-w-[68ch] text-lg leading-relaxed text-pretty">{evaluation.feedback}</p>

      <div className="grid gap-8 sm:grid-cols-2">
        <Points title="What worked" points={evaluation.strengths} />
        <Points title="What to improve" points={evaluation.improvementPoints} />
      </div>
    </div>
  );
}

export function Points({
  title,
  points,
  empty,
}: {
  title: string;
  points: string[];
  empty?: string; // shown when there are no points; without it the section is hidden
}) {
  if (points.length === 0 && !empty) return null;
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      {points.length === 0 ? (
        <p className="text-muted">{empty}</p>
      ) : (
        <ul className="max-w-[68ch] list-disc space-y-1.5 pl-5 leading-relaxed marker:text-forest">
          {points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
