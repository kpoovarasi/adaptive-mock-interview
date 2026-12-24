import Link from "next/link";
import { ScoreRow } from "@/components/evaluation-view";
import { limeButton, SiteHeader } from "@/components/ui";

const CRITERIA = [
  { name: "Correctness", text: "Is what you said technically right?" },
  { name: "Depth", text: "Did you explain enough for the level you chose?" },
  { name: "Relevance", text: "Did you answer the question that was asked?" },
];

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <section className="on-forest bg-forest text-white">
          <div className="mx-auto grid max-w-6xl gap-14 px-5 pt-12 pb-20 sm:px-8 lg:grid-cols-[1fr_1.05fr] lg:items-center lg:pt-20 lg:pb-28">
            <div>
              <h1 className="font-display text-5xl leading-[1.05] font-bold tracking-tight text-balance sm:text-6xl">
                Practise the interview before the interview
              </h1>
              <p className="mt-6 max-w-[48ch] text-lg leading-relaxed text-white/85">
                Choose a role, your skills and a difficulty. Answer questions written for you, one
                after another, like in a real interview. Each one gets harder or easier to match
                your last answer, and a final report shows your scores and what to work on.
              </p>
              <Link href="/start" className={`${limeButton} mt-9 text-lg`}>
                Start interview
              </Link>
            </div>

            <figure className="rounded-2xl bg-forest-light p-6 sm:p-8">
              <p className="font-display text-xl leading-snug font-semibold">
                Explain the difference between a list and a tuple in Python. When would you choose
                to use one over the other?
              </p>
              <p className="mt-5 rounded-xl bg-white p-4 text-ink">
                A list can be changed but a tuple cannot.
              </p>
              <dl className="mt-7 grid gap-3 text-lime">
                <ScoreRow label="Correctness" score={8} />
                <ScoreRow label="Depth" score={4} />
                <ScoreRow label="Relevance" score={8} />
              </dl>
              <p className="mt-7 leading-relaxed text-white/90">
                You correctly identified the core mutability difference between lists and tuples.
                However, you should add more detail about syntax and practical use cases.
              </p>
              <figcaption className="mt-5 text-sm text-white/75">
                A real result from testing this app, with the feedback shortened. Total: 6.7 out
                of 10.
              </figcaption>
            </figure>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24">
          <h2 className="max-w-[24ch] font-display text-3xl font-bold text-balance sm:text-4xl">
            Every answer is scored on three things
          </h2>
          <dl className="mt-10 border-t border-line">
            {CRITERIA.map(({ name, text }) => (
              <div
                key={name}
                className="grid gap-1 border-b border-line py-6 sm:grid-cols-[16rem_1fr] sm:items-baseline"
              >
                <dt className="font-display text-2xl font-semibold text-forest">{name}</dt>
                <dd className="text-lg text-muted">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-8 max-w-[65ch] leading-relaxed text-muted">
            An AI model gives each score from 0 to 10, and your total is their average. It can make
            mistakes, so treat the scores as practice guidance.
          </p>
        </section>
      </main>
    </>
  );
}
