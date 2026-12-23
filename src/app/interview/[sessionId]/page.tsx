import type { Metadata } from "next";
import { Suspense } from "react";
import { InterviewRoom, InterviewSkeleton } from "@/components/interview-room";
import { SiteHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Interview" };

// The session ID is only known when the page is requested, so Next.js needs a
// Suspense fallback to show first.
export default function InterviewPage() {
  return (
    <Suspense
      fallback={
        <>
          <SiteHeader />
          <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-10 sm:px-8 sm:py-14">
            <InterviewSkeleton />
          </main>
        </>
      }
    >
      <InterviewRoom />
    </Suspense>
  );
}
