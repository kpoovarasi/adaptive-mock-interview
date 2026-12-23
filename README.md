# AI-Powered Adaptive Mock Interview System

A mock interview application. A student enters their skills, target role and
difficulty level. The system will ask relevant questions, score each answer for
correctness, depth and relevance, adapt the next question to the previous
answer, and produce a final report.

> **Status:** project setup, database, API foundation, Gemini service, question
> generation, answer evaluation, adaptive follow-ups, final reports, the
> screens, rate limiting, metrics and load tests (Phases 1-11) are done.

## Technology stack

| Technology | Purpose | Status |
| --- | --- | --- |
| Next.js (App Router) | Pages and backend API routes | Installed |
| TypeScript (strict mode) | Type-safe application code | Installed |
| Tailwind CSS | Styling | Installed |
| PostgreSQL + Prisma ORM 7 | Data storage | Installed |
| Zod | Request validation | Installed |
| Vitest | Automated tests | Installed |
| k6 | Load tests | Installed separately, not through npm |
| Gemini API (`@google/genai`) | Question generation and evaluation | Both done |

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
| `npm run test:live` | Makes 7 real Gemini calls to check the key, model and prompts. Can fail when Google is overloaded |
| `npm run test:load` | Runs a load test on this computer with a simulated Gemini. See [docs/SCALABILITY.md](docs/SCALABILITY.md) |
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
| `GEMINI_FALLBACK_MODEL` | Writes questions when the main model is overloaded (default `gemini-helium`) |
| `GEMINI_MAX_CONCURRENCY` | Most Gemini calls running at once per app process (default 8) |
| `GEMINI_MAX_QUEUE` | Most Gemini calls waiting per app process (default 200) |
| `METRICS_TOKEN` | Turns on `GET /api/metrics` for anyone who has the token (off by default) |
| `RATE_LIMIT_AI_PER_MINUTE` | AI requests per student (default 30) |
| `RATE_LIMIT_INTERVIEWS_PER_MINUTE` | New interviews per student (default 10) |
| `RATE_LIMIT_SIGNUPS_PER_MINUTE` | Sign-ups per network address (default 600) |
| `TRUSTED_PROXY_COUNT` | Proxies in front of the app, used to find a visitor's real address (default 1) |
| `LOAD_DATABASE_URL` | Local database for load tests; its name must end in `_load` |

`.env` is ignored by Git. Never commit it, and never give a secret a name
starting with `NEXT_PUBLIC_`, because Next.js exposes those to the browser.

## Screens

| Page | What it shows |
| --- | --- |
| `/` | Landing page with a Start interview button |
| `/start` | Student details, role, skills and difficulty |
| `/interview/{sessionId}` | Question, answer box, scores, feedback and the next question |
| `/report/{sessionId}` | Overall score, strengths, weak areas and suggestions |

The interview page always loads its state from the server, so refreshing keeps
the question, answer and scores. If the AI is busy, the page shows a countdown and
a Try again button.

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
- **Backup model:** if the main model is overloaded, question generation switches to
  the backup model. Scoring never does, because two models may grade differently.
- **Concurrency:** calls beyond the limit wait in a queue in memory. Each app
  process has its own queue.
- **Failures:** `AI_BUSY` means try again after the `Retry-After` header's number of
  seconds. If Google asks for a wait beyond the 30-second limit, the request ends
  at once instead of holding the student. `AI_UNAVAILABLE` means a retry
  will not help, for example because the key is invalid.
- **Logs:** operation, outcome, duration, queue time and token count. Never
  prompts, answers or keys.

**Prompts:** see [docs/PROMPTS.md](docs/PROMPTS.md).

**Model:** `gemini-3.5-flash-lite` is a stable model that Google describes as its
fastest and most cost-effective 3.5 model for high-throughput use. When checked on
23 December 2026 it had a free tier, paid prices of $0.30 (input) and $2.50
(output) per million tokens, and no announced shutdown date. Rate limits apply per
Google project and are shown at https://aistudio.google.com/rate-limit.

**Backup model:** `gemini-helium` was chosen by timing four calls per model with the
real question prompt on 23 December 2026 (free tier, 15-second limit). It is a
small sample taken on one evening, so results at other times may differ.

| Model | Succeeded | Time when successful |
| --- | --- | --- |
| `gemini-3.5-flash-lite` (main) | 4 of 4 | 0.8-4.3 s |
| `gemini-helium` (backup) | 4 of 4 | 2.2-5.7 s |
| `gemini-3.1-flash-lite` | 1 of 4 | 2.2 s |
| `gemini-3.6-flash` | 0 of 4 | none |
| `gemini-3.8-flash` | 0 of 4 | none |

**Privacy:** requests are sent with `store: false`. Separately, Google's pricing
page says free-tier content is used to improve its products and paid-tier content
is not. Do not use real students' data on the free tier without telling them.

## Answer scoring

Gemini scores each answer from 0 to 10 in whole numbers:

| Criterion | Question it answers |
| --- | --- |
| Correctness | Is the answer factually and technically correct? |
| Depth | Is there enough explanation and detail for the difficulty level? |
| Relevance | Does it directly address the question? |

The server then calculates the total in `src/lib/scoring.ts`, giving each criterion
equal weight:

```text
totalScore = (correctnessScore + depthScore + relevanceScore) / 3, rounded to 1 decimal
```

The answer is saved before Gemini is called. If Gemini is unavailable, the answer
stays saved with a pending evaluation, and sending it again retries the scoring.
Each answer can have only one evaluation, even with simultaneous requests. Scores
come from an AI model, so the same answer may score slightly differently in
different interviews.

## Adaptive rules

`decideNext` in `src/lib/adaptive.ts` chooses the next question's strategy, skill and
difficulty from the total scores in the current session. It is plain code with no
AI, so the same scores always give the same decision. Gemini then writes a
question to fit, and cannot change the decision.

| Last answer | Strategy | Difficulty | Skill |
| --- | --- | --- | --- |
| Strong: total 7.5 or more | `DEEPER` | One level up | Same |
| Mixed: total 4.0 to 7.4 | `FOCUSED` on the lowest of the three scores | Same | Same |
| Weak: total below 4.0 | `SIMPLER` | One level down | Same |
| Second weak answer in a row on a skill | `NEW_TOPIC` | One level down | The least asked other skill |
| Third question in a row on a skill | `NEW_TOPIC` | Set by the score as above | The least asked other skill |

- Difficulty never goes below `BEGINNER` or above `ADVANCED`.
- If the student listed one skill, two weak answers lead to a different topic
  within that skill, and the three-in-a-row rule does not apply.
- When scores tie for lowest, correctness is chosen first, then depth.
- With no previous answer, the first question is generated as usual.
- At the question limit, no more questions are generated.

**Why these limits:** 7.5 needs good marks on all three criteria, or excellent marks
on two, so one lucky score does not raise the level. Below 4.0 the answer is
mostly lacking on the scoring scale. They are starting values chosen by
judgement, not tuned on real student data.

## Session states

| Status | Meaning | Moves to |
| --- | --- | --- |
| `NOT_STARTED` | Created, no questions yet | `IN_PROGRESS` when the first question is saved |
| `IN_PROGRESS` | Accepts answers and new questions | `COMPLETED` when the report is saved |
| `COMPLETED` | Has a report and can no longer change | Nothing |
| `FAILED` | Reserved for closing a session by hand. The app never sets it, because every failure can be retried | Nothing |

All state is in PostgreSQL, so a browser refresh or server restart loses nothing.
Every change locks its session row first, so simultaneous requests for one
session run one after the other, while other sessions are not held up. Gemini is
always called outside the lock.

## Final report

```text
overallScore = average of the totalScore of every answered question, rounded to 1 decimal
```

The server calculates the score from the saved evaluations, so it can always be
reproduced. Unanswered questions are not counted. Gemini writes the strengths,
weak areas and suggestions from the saved evaluations of that session only. If
Gemini is unavailable, the server builds a simpler report from the feedback the
student already received, so finishing never depends on the AI. The report and
the `COMPLETED` status are saved in one transaction.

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
