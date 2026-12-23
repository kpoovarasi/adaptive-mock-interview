# AI-Powered Adaptive Mock Interview System

A mock interview application. A student enters their skills, target role and
difficulty level. The system will ask relevant questions, score each answer for
correctness, depth and relevance, adapt the next question to the previous
answer, and produce a final report.

> **Status:** project setup, database, API foundation and the Gemini service
> (Phases 1, 3, 4 and 5) are done. The interview features that use Gemini and the
> user interface are not built yet.

## Technology stack

| Technology | Purpose | Status |
| --- | --- | --- |
| Next.js (App Router) | Pages and backend API routes | Installed |
| TypeScript (strict mode) | Type-safe application code | Installed |
| Tailwind CSS | Styling | Installed |
| PostgreSQL + Prisma ORM 7 | Data storage | Installed |
| Zod | Request validation | Installed |
| Vitest | Automated tests | Installed |
| Gemini API (`@google/genai`) | Question generation and evaluation | Service installed, features planned |

## Prerequisites

- Node.js 22.18+ (22.x), 24.11+ (24.x), or 26+
- npm (included with Node.js)
- Git
- PostgreSQL (developed against version 18)

## Local setup

Run these commands from the project folder (the one containing `package.json`):

```bash
npm install
```

Copy `.env.example` to `.env`, replace `USER` and `PASSWORD` in both database
URLs, and set `SESSION_SECRET`. Then create the database tables and start the app:

```bash
npm run db:deploy
npm run dev
```

Open http://localhost:3000. Press `Ctrl+C` in the terminal to stop the server.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the development server |
| `npm run lint` | Checks for common code mistakes |
| `npm run typecheck` | Checks TypeScript types |
| `npm run build` | Creates a production build |
| `npm start` | Runs the production build |
| `npm test` | Runs the automated tests against the test database |
| `npm run test:live` | Makes 3 real Gemini calls to check the key and model. Can fail when Google is overloaded |
| `npm run db:deploy` | Applies existing migrations, creating the database if needed |
| `npm run db:migrate` | After editing the schema: creates and applies a new migration |

## Environment variables

Set these in `.env`:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `TEST_DATABASE_URL` | Separate test database; its name must end in `_test` |
| `DATABASE_POOL_MAX` | Most database connections per app process (default 10) |
| `SESSION_SECRET` | Signs the student cookie; at least 32 random characters |
| `GEMINI_API_KEY` | Gemini API key, used only on the server |
| `GEMINI_MODEL` | Gemini model (default `gemini-3.5-flash-lite`) |
| `GEMINI_MAX_CONCURRENCY` | Most Gemini calls running at once per app process (default 8) |
| `GEMINI_MAX_QUEUE` | Most Gemini calls waiting per app process (default 200) |

`.env` is ignored by Git. Never commit it, and never give a secret a name
starting with `NEXT_PUBLIC_`, because Next.js exposes those to the browser.

## API

See [docs/API.md](docs/API.md) for every route, response and error code. Each
request writes one JSON log line with a request ID, status and duration. Logs
leave out names, emails and answers.

## Gemini service

All Gemini calls go through `generateJson` in `src/lib/gemini.ts`, which runs only
on the server.

- **Output:** Gemini receives a JSON schema, and the reply is validated again with
  Zod. Missing fields, scores outside 0-10, empty questions and unknown
  difficulties are rejected.
- **Timeouts:** 15 seconds per call and 30 seconds in total, including waiting and
  retries. In a small test, successful replies took 0.9 to 8.7 seconds.
- **Retries:** at most 3 attempts, only for timeouts, network errors, 408, 429, 5xx
  and malformed output. Delays start around 0.5 seconds, double each time, include
  a random part, and respect the wait time Google asks for.
- **Concurrency:** calls beyond the limit wait in a queue in memory. Each app
  process has its own queue.
- **Failures:** `AI_BUSY` means try again after the `Retry-After` header's number of
  seconds. If Google asks for a wait beyond the 30-second limit, the request ends
  at once instead of holding the student. `AI_UNAVAILABLE` means a retry
  will not help, for example because the key is invalid.
- **Logs:** operation, outcome, duration, queue time and token count. Never
  prompts, answers or keys.

**Model:** `gemini-3.5-flash-lite` is a stable model that Google describes as its
fastest and most cost-effective 3.5 model for high-throughput use. When checked on
23 December 2026 it had a free tier, paid prices of $0.30 (input) and $2.50
(output) per million tokens, and no announced shutdown date. Rate limits apply per
Google project and are shown at https://aistudio.google.com/rate-limit.

**Privacy:** requests are sent with `store: false`. Separately, Google's pricing
page says free-tier content is used to improve its products and paid-tier content
is not. Do not use real students' data on the free tier without telling them.

## Database

The schema is in `prisma/schema.prisma`:

```text
Student 1--* InterviewSession 1--* Question 1--0..1 Answer 1--0..1 Evaluation
                              1--0..1 FinalReport
```

- IDs are random UUIDs, and timestamps are stored in UTC.
- Unique constraints allow one question per sequence number in a session, one
  answer per question, one evaluation per answer and one report per session.
- Check constraints keep all scores between 0 and 10.
- Deleting a student deletes their sessions and everything inside them.
- Load sessions with `findOwnedSession(sessionId, studentId)`, which returns
  nothing when the session belongs to someone else.
- All requests in one app process share a connection pool (`src/lib/db.ts`).

Prisma is pinned to version 7 because version 8 replaces `schema.prisma`,
`PrismaClient` and the migration commands with a different design.
