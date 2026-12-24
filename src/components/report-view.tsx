"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { callApi, toFailure, type ApiFailure } from "@/lib/client-api";
import type { Report } from "@/types/api";
import { Points, ScoreRow } from "./evaluation-view";
import { ErrorNotice, primaryButton, secondaryButton } from "./ui";

export function ReportView() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [report, setReport] = useState<Report | null>(null);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true; // ignore a reply that arrives after leaving the page
    callApi<Report>(`/reports/${sessionId}`).then(
      ({ data }) => current && setReport(data),
      (error) => current && setFailure(toFailure(error)),
    );
    return () => {
      current = false;
    };
  }, [sessionId, attempt]);

  if (failure) {
    const noReport = failure.code === "REPORT_NOT_FOUND";
    const missing = ["SESSION_NOT_FOUND", "UNAUTHENTICATED", "VALIDATION_ERROR"].includes(
      failure.code,
    );
    return (
      <div className="grid justify-items-start gap-5">
        <h1 className="sr-only">Interview report</h1>
        <ErrorNotice>
          {noReport
            ? "This interview is not finished, so it has no report yet."
            : missing
              ? "We could not find this report in this browser."
              : failure.message}
        </ErrorNotice>
        {noReport || missing ? (
          <Link href={noReport ? `/interview/${sessionId}` : "/start"} className={primaryButton}>
            {noReport ? "Continue the interview" : "Start a new interview"}
          </Link>
        ) : (
          <button
            type="button"
            className={secondaryButton}
            onClick={() => {
              setFailure(null);
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        )}
      </div>
    );
  }
  if (!report) return <ReportSkeleton />;

  const count = report.questionsAnswered;
  return (
    <article className="grid gap-12">
      <header>
        <h1 className="font-display text-4xl font-bold text-balance">
          Your {report.targetRole} interview report
        </h1>
        <p className="mt-3 text-lg text-muted">
          Based on {count} answered {count === 1 ? "question" : "questions"}.
        </p>
      </header>

      <section className="grid gap-x-14 gap-y-8 rounded-2xl bg-forest p-6 text-white sm:grid-cols-[auto_1fr] sm:items-center sm:p-10">
        <p>
          <span className="font-display text-7xl font-bold text-lime tabular-nums">
            {report.overallScore}
          </span>
          <span className="text-xl"> / 10</span>
          <span className="block font-medium">Overall score</span>
        </p>
        <dl className="grid gap-3 text-lime">
          <ScoreRow label="Correctness" score={report.averageScores.correctness} />
          <ScoreRow label="Depth" score={report.averageScores.depth} />
          <ScoreRow label="Relevance" score={report.averageScores.relevance} />
        </dl>
      </section>

      <div className="grid gap-10 sm:grid-cols-2">
        <Points
          title="Strengths"
          points={report.strengths}
          empty="No clear strengths showed up this time."
        />
        <Points
          title="Weak areas"
          points={report.weakAreas}
          empty="No clear weak areas showed up this time."
        />
      </div>
      <Points title="What to do next" points={report.suggestions} />

      <div className="flex flex-wrap gap-4 border-t border-line pt-8">
        <Link href="/start" className={primaryButton}>
          Start another interview
        </Link>
        <Link href={`/interview/${sessionId}`} className={secondaryButton}>
          Review my answers and feedback
        </Link>
      </div>
    </article>
  );
}

export function ReportSkeleton() {
  return (
    <div role="status" className="grid gap-6">
      <p className="text-muted">Loading your report.</p>
      <div aria-hidden className="grid animate-pulse gap-6">
        <div className="h-10 w-3/4 rounded-lg bg-mist" />
        <div className="h-48 rounded-2xl bg-mist" />
        <div className="h-32 rounded-lg bg-mist" />
      </div>
    </div>
  );
}
