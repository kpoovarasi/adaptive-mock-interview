import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportSkeleton, ReportView } from "@/components/report-view";
import { SiteHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Interview report" };

export default function ReportPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-10 sm:px-8 sm:py-14">
        <Suspense fallback={<ReportSkeleton />}>
          <ReportView />
        </Suspense>
      </main>
    </>
  );
}
