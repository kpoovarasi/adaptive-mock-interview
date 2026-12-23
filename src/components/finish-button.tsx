"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { callApi, toFailure } from "@/lib/client-api";
import { ErrorNotice, primaryButton, secondaryButton } from "./ui";

/** Ends the interview and opens the report. */
export function FinishButton({
  sessionId,
  label,
  primary = false,
}: {
  sessionId: string;
  label: string;
  primary?: boolean;
}) {
  const router = useRouter();
  const [problem, setProblem] = useState("");
  const [isPending, startTransition] = useTransition();

  function finish() {
    if (isPending) return;
    setProblem("");
    startTransition(async () => {
      try {
        await callApi(`/interviews/${sessionId}/complete`, { completionReason: "STUDENT_ENDED" });
        router.push(`/report/${sessionId}`);
      } catch (error) {
        setProblem(toFailure(error).message);
      }
    });
  }

  return (
    <div className="grid justify-items-start gap-3">
      <button
        type="button"
        className={primary ? primaryButton : secondaryButton}
        disabled={isPending}
        onClick={finish}
      >
        {isPending ? "Writing your report…" : label}
      </button>
      {problem && <ErrorNotice>{problem}</ErrorNotice>}
    </div>
  );
}
