"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Question } from "@/types/api";
import { EvaluationView } from "./evaluation-view";
import { ErrorNotice, primaryButton } from "./ui";

const MAX_LENGTH = 10_000; // same limit as the server

function QuestionHeading({
  question,
  questionLimit,
  focus = false,
}: {
  question: Question;
  questionLimit: number;
  focus?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focus) heading.current?.focus();
  }, [focus]);

  return (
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
  );
}

/** The current question with its answer box. */
export function QuestionPanel({
  question,
  questionLimit,
  isNew,
  busy,
  problem,
  onSubmit,
}: {
  question: Question;
  questionLimit: number;
  isNew: boolean; // just added: move the student to it
  busy: boolean;
  problem?: string;
  onSubmit: (text: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [empty, setEmpty] = useState(false);
  const isLast = question.sequenceNumber >= questionLimit;
  const message = empty ? "Write an answer first." : problem;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    setEmpty(!text);
    if (text) onSubmit(text);
  }

  return (
    <article className="grid gap-6">
      <QuestionHeading question={question} questionLimit={questionLimit} focus={isNew} />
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
            {busy ? "Submitting your answer…" : isLast ? "Submit and finish" : "Submit answer"}
          </button>
          <p className="text-muted">
            {isLast
              ? "This is the last question. Your report comes next."
              : "You can submit once per question. Your scores come at the end."}
          </p>
        </div>
      </form>
      {message && !busy && <ErrorNotice>{message}</ErrorNotice>}
    </article>
  );
}

/** One question after the interview: the saved answer with its scores and feedback. */
export function QuestionReview({
  question,
  questionLimit,
}: {
  question: Question;
  questionLimit: number;
}) {
  const { answer } = question;
  return (
    <article className="grid gap-6">
      <QuestionHeading question={question} questionLimit={questionLimit} />
      {answer ? (
        <section>
          <h3 className="mb-2 font-semibold">Your answer</h3>
          <p className="max-w-[68ch] leading-relaxed wrap-anywhere whitespace-pre-wrap">
            {answer.text}
          </p>
        </section>
      ) : (
        <p className="text-muted">You finished the interview without answering this one.</p>
      )}
      {answer?.evaluation && <EvaluationView evaluation={answer.evaluation} />}
    </article>
  );
}
