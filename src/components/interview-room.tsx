"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { callApi, toFailure, type ApiFailure } from "@/lib/client-api";
import type { Answer, InterviewSession, Question } from "@/types/api";
import { FinishButton } from "./finish-button";
import { NextStep } from "./next-step";
import { QuestionPanel } from "./question-panel";
import { RetryNotice } from "./retry-notice";
import { ErrorNotice, primaryButton, secondaryButton, SiteHeader } from "./ui";

/** Loads the interview from the server, so refreshing the page loses nothing. */
async function openInterview(sessionId: string) {
  const path = `/interviews/${sessionId}`;
  const { data } = await callApi<InterviewSession>(path);
  if (data.status !== "NOT_STARTED") return data;
  await callApi(`${path}/questions`, {}); // asks the AI for the first question
  return (await callApi<InterviewSession>(path)).data;
}

export function InterviewRoom() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [session, setSession] = useState<InterviewSession | null>(null);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [newQuestionId, setNewQuestionId] = useState("");
  const opening = useRef(false);

  function open() {
    // React runs effects twice in development. Send the requests only once.
    if (opening.current) return;
    opening.current = true;
    openInterview(sessionId)
      .then(
        (loaded) => {
          setSession(loaded);
          setFailure(null);
        },
        (error) => setFailure(toFailure(error)),
      )
      .finally(() => {
        opening.current = false;
        setAttempt((n) => n + 1);
        setBusy(false);
      });
  }

  // Next.js keeps visited pages in memory and runs their effects again when they
  // are shown, so coming back from the report always loads the latest state.
  const onShow = useEffectEvent(open);
  useEffect(() => {
    onShow();
  }, [sessionId]);

  function retry() {
    setBusy(true);
    open();
  }

  function saveAnswer(questionId: string, answer: Answer) {
    setSession(
      (current) =>
        current && {
          ...current,
          questions: current.questions.map((q) => (q.id === questionId ? { ...q, answer } : q)),
        },
    );
  }

  function addQuestion(question: Question) {
    setNewQuestionId(question.id);
    setSession((current) => current && { ...current, questions: [...current.questions, question] });
  }

  const closed = session?.status === "COMPLETED";
  const last = session?.questions.at(-1);
  // Lets a student stop at a question they do not want to answer.
  const canSkipToReport = !closed && last && !last.answer && last.sequenceNumber > 1;

  return (
    <>
      <SiteHeader>
        {session && <p className="text-white/85">{session.targetRole} interview</p>}
      </SiteHeader>
      <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-10 sm:px-8 sm:py-14">
        <h1 className="sr-only">Mock interview</h1>
        {failure ? (
          <Failure key={attempt} failure={failure} busy={busy} onRetry={retry} />
        ) : session ? (
          <div className="grid gap-16">
            {session.questions.map((question) => (
              <QuestionPanel
                key={question.id}
                sessionId={sessionId}
                question={question}
                isNew={question.id === newQuestionId}
                closed={closed}
                questionLimit={session.progress.questionLimit}
                onAnswered={(answer) => saveAnswer(question.id, answer)}
              />
            ))}
            {canSkipToReport && (
              <FinishButton sessionId={sessionId} label="Skip this and get my report" />
            )}
            {closed && (
              <Link href={`/report/${sessionId}`} className={`${primaryButton} justify-self-start`}>
                View final report
              </Link>
            )}
            {!closed && last?.answer?.evaluation && (
              <NextStep
                key={session.questions.length}
                session={session}
                onQuestion={addQuestion}
                onOutOfDate={retry}
              />
            )}
          </div>
        ) : (
          <InterviewSkeleton />
        )}
      </main>
    </>
  );
}

function Failure({
  failure,
  busy,
  onRetry,
}: {
  failure: ApiFailure;
  busy: boolean;
  onRetry: () => void;
}) {
  if (failure.code === "AI_BUSY") {
    return (
      <RetryNotice
        message="The AI is busy and could not write your question yet. Your interview is saved."
        seconds={failure.retryAfterSeconds}
        busy={busy}
        onRetry={onRetry}
      />
    );
  }

  // Trying again cannot help when the interview is missing or not theirs.
  const missing = ["SESSION_NOT_FOUND", "UNAUTHENTICATED", "VALIDATION_ERROR"].includes(
    failure.code,
  );
  return (
    <div className="grid justify-items-start gap-5">
      <ErrorNotice>
        {missing ? "We could not find this interview in this browser." : failure.message}
      </ErrorNotice>
      {missing ? (
        <Link href="/start" className={primaryButton}>
          Start a new interview
        </Link>
      ) : (
        <button type="button" className={secondaryButton} disabled={busy} onClick={onRetry}>
          {busy ? "Trying again…" : "Try again"}
        </button>
      )}
    </div>
  );
}

export function InterviewSkeleton() {
  return (
    <div role="status" className="grid gap-6">
      <p className="text-muted">Preparing your question. This usually takes a few seconds.</p>
      <div aria-hidden className="grid animate-pulse gap-3">
        <div className="h-9 w-11/12 rounded-lg bg-mist" />
        <div className="h-9 w-2/3 rounded-lg bg-mist" />
        <div className="mt-5 h-56 rounded-lg bg-mist" />
      </div>
    </div>
  );
}
