import Link from "next/link";
import type { ReactNode } from "react";

const button =
  "inline-flex min-h-12 items-center justify-center rounded-lg px-6 font-semibold transition-colors duration-150 disabled:cursor-not-allowed";

export const primaryButton = `${button} bg-forest text-white hover:bg-forest-light active:bg-ink disabled:bg-line disabled:text-muted`;
export const limeButton = `${button} bg-lime text-forest hover:bg-white active:bg-mist`;
export const secondaryButton = `${button} border border-forest bg-white text-forest hover:bg-mist active:bg-line disabled:border-line disabled:text-muted`;

export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="on-forest bg-forest text-white">
      <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-x-6 px-5 py-3 sm:px-8">
        <Link href="/" className="font-display text-lg font-bold">
          Mock Interview
        </Link>
        {children}
      </div>
    </header>
  );
}

export function ErrorNotice({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-lg bg-danger-soft p-4 text-danger">
      {children}
    </div>
  );
}
