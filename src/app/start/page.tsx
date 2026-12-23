import type { Metadata } from "next";
import { StartForm } from "@/components/start-form";
import { SiteHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Start an interview" };

export default function StartPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-10 sm:px-8 sm:py-14">
        <h1 className="font-display text-4xl font-bold text-balance">Set up your interview</h1>
        <p className="mt-3 mb-10 max-w-[60ch] text-lg leading-relaxed text-muted">
          Your role, skills and difficulty decide your first question. After that, your answers do. Your name and email are
          not sent to the AI.
        </p>
        <StartForm />
      </main>
    </>
  );
}
