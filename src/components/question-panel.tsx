"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { callApi, toFailure } from "@/lib/client-api";
import type { Answer, AnswerResult, Question } from "@/types/api";
import { EvaluationView } from "./evaluation-view";
import { RetryNotice } from "./retry-notice";
import { ErrorNotice, primaryButton } from "./ui";

const MAX_LENGTH = 10_000; // same limit as the server

/** One question with its answer box, or its saved answer and scores. */
export function QuestionPanel({
  sessionId,
  question,
  isNew,
  closed,
  questionLimit,
  onAnswered,
}: {
  sessionId: string;
  question: Question;
  isNew: boolean; // just added: move the student to it
  closed: boolean; // the interview has ended, so nothing can be sent
  questionLimit: number;
  onAnswered: (answer: Answer) => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // attempt restarts the countdown, even if the wait is the same length again.
  const [wait, setWait] = useState({ seconds: 0, attempt: 0 });
  const sending = useRef(false); // changes at once, unlike state, so a double click sends once
  const heading = useRef<HTMLHeadingElement>(null);
  const { answer } = question;

  useEffect(() => {
    if (isNew) heading.current?.focus();
  }, [isNew]);

  async function submit(text: string) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem("");
    try {
      const { data, retryAfterSeconds } = await callApi<AnswerResult>(
        `/interviews/${sessionId}/answers`,
        { questionId: question.id, answerText: text },
      );
      setWait((w) => ({ seconds: retryAfterSeconds, attempt: w.attempt + 1 }));
      onAnswered({ id: data.answerId, text, evaluation: data.evaluation });
    } catch (error) {
      setProblem(toFailure(error).message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (draft.trim()) void submit(draft.trim());
    else setProblem("Write an answer first.");
  }

  return (
    <article className="grid gap-6">
      <div>
        <p className="mb-3 text-muted">
          Question {question.sequenceNumber} of {questionLimit}, {question.skill},{" "}
          {question.difficulty.toLowerCase()}
        </p>
        <h2
          ref={heading}
          tabIndex={-1}
          className="scroll-mt-20 outline-none max-w-[34ch] font-display text-2xl leading-snug font-semibold text-balance sm:max-w-[42ch] sm:text-3xl sm:leading-snug"
        >
          {question.text}
        </h2>
      </div>

      {answer ? (
        <section>
          <h3 className="mb-2 font-semibold">Your answer</h3>
          <p className="max-w-[68ch] leading-relaxed wrap-anywhere whitespace-pre-wrap">
            {answer.text}
          </p>
        </section>
      ) : closed ? (
        <p className="text-muted">You finished the interview without answering this one.</p>
      ) : (
        <form onSubmit={handleSubmit} className="grid gap-4">
          <label htmlFor={`answer-${question.id}`} className="font-semibold">
            Your answer
          </label>
          <textarea
            id={`answer-${question.id}`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={MAX_LENGTH}
            readOnly={busy}
            rows={8}
            placeholder="Explain it as you would to an interviewer. Examples help your depth score."
            className="w-full rounded-lg border border-muted p-4 text-lg leading-relaxed placeholder:text-muted read-only:bg-mist"
          />
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" className={primaryButton} disabled={busy}>
              {busy ? "Scoring your answer…" : "Submit answer"}
            </button>
            <p className="text-muted">You can submit once per question.</p>
          </div>
        </form>
      )}

      {problem && <ErrorNotice>{problem}</ErrorNotice>}
      {answer && !answer.evaluation && (
        <RetryNotice
          key={wait.attempt}
          message="Your answer is saved. The AI is busy, so it has not been scored yet."
          seconds={wait.seconds}
          busy={busy}
          onRetry={() => void submit(answer.text)}
        />
      )}
      <div aria-live="polite">
        {busy && !answer && <p className="text-muted">This usually takes a few seconds.</p>}
        {answer?.evaluation && <EvaluationView evaluation={answer.evaluation} />}
      </div>
    </article>
  );
}
