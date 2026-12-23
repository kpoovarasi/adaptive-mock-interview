"use client";

import { useEffect, useState } from "react";
import { secondaryButton } from "./ui";

/** Explains a temporary AI problem and enables "Try again" when the wait is over. */
export function RetryNotice({
  message,
  seconds,
  busy,
  onRetry,
}: {
  message: string;
  seconds: number;
  busy: boolean;
  onRetry: () => void;
}) {
  const [remaining, setRemaining] = useState(seconds);

  useEffect(() => {
    if (remaining <= 0) return;
    const timer = setTimeout(() => setRemaining(remaining - 1), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);

  return (
    <div className="flex flex-col items-start gap-4 rounded-lg bg-wait-soft p-5 text-wait">
      <p role="status">{message}</p>
      <button
        type="button"
        className={secondaryButton}
        disabled={busy || remaining > 0}
        onClick={onRetry}
      >
        {busy ? "Trying again…" : remaining > 0 ? `Try again in ${remaining}s` : "Try again"}
      </button>
    </div>
  );
}
