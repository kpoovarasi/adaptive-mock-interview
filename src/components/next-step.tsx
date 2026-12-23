"use client";

import { useRef, useState } from "react";
import { callApi, toFailure, type ApiFailure } from "@/lib/client-api";
import type { InterviewSession, Question } from "@/types/api";
import { FinishButton } from "./finish-button";
import { RetryNotice } from "./retry-notice";
import { ErrorNotice, primaryButton } from "./ui";

/** Shown under a scored answer: get the next question, or finish. */
export function NextStep({
  session,
  onQuestion,
  onOutOfDate,
}: {
  session: InterviewSession;
  onQuestion: (question: Question) => void;
  onOutOfDate: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const sending = useRef(false);

  async function getNext() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      const { data } = await callApi<{ nextQuestion: Omit<Question, "answer"> }>(
        `/interviews/${session.sessionId}/next-question`,
        {},
      );
      onQuestion({ ...data.nextQuestion, answer: null });
    } catch (error) {
      const found = toFailure(error);
      // The question already exists, for example from another tab. Load it.
      if (found.code === "QUESTION_UNANSWERED") onOutOfDate();
      else setFailure(found);
      setAttempt((n) => n + 1);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  if (session.questions.length >= session.progress.questionLimit) {
    return (
      <section className="grid justify-items-start gap-4 border-t border-line pt-8">
        <h2 className="font-display text-2xl font-semibold">You answered every question</h2>
        <p className="max-w-[60ch] leading-relaxed">
          Your report brings together your scores, strengths and what to work on next.
        </p>
        <FinishButton sessionId={session.sessionId} label="Get my final report" primary />
      </section>
    );
  }

  if (failure?.code === "AI_BUSY") {
    return (
      <RetryNotice
        key={attempt}
        message="The AI is busy and could not write your next question yet. Your answers are saved."
        seconds={failure.retryAfterSeconds}
        busy={busy}
        onRetry={() => void getNext()}
      />
    );
  }

  return (
    <section className="grid justify-items-start gap-4 border-t border-line pt-8">
      {failure && <ErrorNotice>{failure.message}</ErrorNotice>}
      <p className="max-w-[60ch] leading-relaxed">
        Your next question depends on how you did here. A strong answer leads to something harder,
        and a weak one to something simpler.
      </p>
      <div className="flex flex-wrap items-start gap-4">
        <button
          type="button"
          className={primaryButton}
          disabled={busy}
          onClick={() => void getNext()}
        >
          {busy ? "Choosing your next question…" : "Next question"}
        </button>
        <FinishButton sessionId={session.sessionId} label="Finish now and get my report" />
      </div>
    </section>
  );
}
