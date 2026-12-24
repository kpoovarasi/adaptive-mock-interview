"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ApiFailure, callApi, toFailure } from "@/lib/client-api";
import type { Answer, AnswerResult, InterviewSession, Question } from "@/types/api";
import { FinishButton } from "./finish-button";
import { QuestionPanel, QuestionReview } from "./question-panel";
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

/** Sends an answer. It is saved even when the AI is too busy to score it yet. */
async function sendAnswer(sessionId: string, questionId: string, answerText: string) {
  const { data, retryAfterSeconds } = await callApi<AnswerResult>(
    `/interviews/${sessionId}/answers`,
    { questionId, answerText },
  );
  return { ...data, retryAfterSeconds };
}

const scoringBusy = (seconds: number) => new ApiFailure("AI_BUSY", "The AI is busy.", [], seconds);

/**
 * Shows one question at a time. Submitting an answer leads straight to the next
 * question, and the last answer leads to the report. The API returns each score at
 * once, but this screen shows them only after the interview, like a real one.
 */
export function InterviewRoom() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const router = useRouter();
  const [session, setSession] = useState<InterviewSession | null>(null);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [newQuestionId, setNewQuestionId] = useState("");
  const working = useRef(false); // changes at once, unlike state, so a double click sends once
  const visible = useRef(false);

  /** Runs one step at a time and shows its error, if any. */
  async function run(step: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await step();
      setFailure(null);
    } catch (error) {
      setFailure(toFailure(error));
      setAttempt((n) => n + 1);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  /** Also picks up where a refresh or a busy AI interrupted the interview. */
  async function load() {
    const loaded = await openInterview(sessionId);
    setSession(loaded);
    const last = loaded.questions.at(-1);
    if (loaded.status !== "IN_PROGRESS" || !last?.answer) return;
    if (last.answer.evaluationStatus === "PENDING") {
      // Sending the same answer again retries the scoring.
      const result = await sendAnswer(sessionId, last.id, last.answer.text);
      if (result.evaluationStatus === "PENDING") throw scoringBusy(result.retryAfterSeconds);
    }
    await moveOn(loaded);
  }

  async function submit(current: InterviewSession, question: Question, text: string) {
    const { answerId, evaluationStatus, evaluation, retryAfterSeconds } = await sendAnswer(
      sessionId,
      question.id,
      text,
    );
    const answer: Answer = { id: answerId, text, evaluationStatus, evaluation };
    const answered = {
      ...current,
      questions: current.questions.map((q) => (q.id === question.id ? { ...q, answer } : q)),
    };
    setSession(answered);
    if (evaluationStatus === "PENDING") throw scoringBusy(retryAfterSeconds);
    await moveOn(answered);
  }

  /** Every question so far is answered: get the next one, or finish. */
  async function moveOn(answered: InterviewSession) {
    if (answered.questions.length >= answered.progress.questionLimit) {
      await callApi(`/interviews/${sessionId}/complete`, {
        completionReason: "QUESTION_LIMIT_REACHED",
      });
      // Do not pull back a student who has opened another page meanwhile.
      if (visible.current) router.push(`/report/${sessionId}`);
      return;
    }
    try {
      const { data } = await callApi<{ nextQuestion: Omit<Question, "answer"> }>(
        `/interviews/${sessionId}/next-question`,
        {},
      );
      const question = { ...data.nextQuestion, answer: null };
      setNewQuestionId(question.id);
      setSession({ ...answered, questions: [...answered.questions, question] });
    } catch (error) {
      // The question already exists, for example from another tab. Load it.
      if (toFailure(error).code !== "QUESTION_UNANSWERED") throw error;
      setSession(await openInterview(sessionId));
    }
  }

  // Next.js keeps visited pages in memory and runs their effects again when they
  // are shown, so coming back from the report always loads the latest state.
  const onShow = useEffectEvent(() => run(load));
  useEffect(() => {
    visible.current = true;
    void Promise.resolve().then(() => onShow()); // effects must not set state at once
    return () => {
      visible.current = false;
    };
  }, [sessionId]);

  const closed = session?.status === "COMPLETED";
  const last = session?.questions.at(-1);
  const current = !closed && last && !last.answer ? last : null;

  return (
    <>
      <SiteHeader>
        {session && <p className="text-white/85">{session.targetRole} interview</p>}
      </SiteHeader>
      <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-10 sm:px-8 sm:py-14">
        <h1 className="sr-only">Mock interview</h1>
        {session && closed ? (
          <div className="grid gap-16">
            {session.questions.map((question) => (
              <QuestionReview
                key={question.id}
                question={question}
                questionLimit={session.progress.questionLimit}
              />
            ))}
            <Link href={`/report/${sessionId}`} className={`${primaryButton} justify-self-start`}>
              View final report
            </Link>
          </div>
        ) : session && current ? (
          <div className="grid gap-16">
            <QuestionPanel
              key={current.id}
              question={current}
              questionLimit={session.progress.questionLimit}
              isNew={current.id === newQuestionId}
              busy={busy}
              problem={failure?.message}
              onSubmit={(text) => void run(() => submit(session, current, text))}
            />
            {/* Lets a student stop at a question they do not want to answer. */}
            {current.sequenceNumber > 1 && !busy && (
              <FinishButton sessionId={sessionId} label="End interview and get my report" />
            )}
          </div>
        ) : failure ? (
          <Failure
            key={attempt}
            failure={failure}
            answersSaved={Boolean(last?.answer)}
            busy={busy}
            onRetry={() => void run(load)}
          />
        ) : (
          <InterviewSkeleton
            message={
              session && session.questions.length >= session.progress.questionLimit
                ? "That was the last question. Writing your report. This usually takes a few seconds."
                : undefined
            }
          />
        )}
      </main>
    </>
  );
}

function Failure({
  failure,
  answersSaved,
  busy,
  onRetry,
}: {
  failure: ApiFailure;
  answersSaved: boolean;
  busy: boolean;
  onRetry: () => void;
}) {
  if (failure.code === "AI_BUSY") {
    return (
      <RetryNotice
        message={
          answersSaved
            ? "Your answer is saved. The AI is busy, so the interview cannot continue yet."
            : "The AI is busy and could not write your question yet. Your interview is saved."
        }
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

export function InterviewSkeleton({
  message = "Preparing your question. This usually takes a few seconds.",
}: {
  message?: string;
}) {
  return (
    <div role="status" className="grid gap-6">
      <p className="text-muted">{message}</p>
      <div aria-hidden className="grid animate-pulse gap-3">
        <div className="h-9 w-11/12 rounded-lg bg-mist" />
        <div className="h-9 w-2/3 rounded-lg bg-mist" />
        <div className="mt-5 h-56 rounded-lg bg-mist" />
      </div>
    </div>
  );
}
