# Scalability

How the app is designed for 500 students at once, and what was measured.

## Where the limits are

500 students at once does not mean 500 Gemini calls at once. Most of the time a
student is reading or writing. An interview with N questions makes 2N + 1 Gemini
calls: N questions, N evaluations and one report.

```text
Gemini calls running at once = calls per second x average seconds per call
```

Gemini is the slowest and most limited part, so the design protects it first.

## What the app does

| Risk | Protection |
| --- | --- |
| Too many Gemini calls at once | At most `GEMINI_MAX_CONCURRENCY` run. Others wait in order, up to `GEMINI_MAX_QUEUE` |
| A queue that never ends | A request waits 30 seconds at most, including retries. Then the student is told to try again, with a `Retry-After` time |
| Gemini is slow, overloaded or over quota | 15-second limit per call and at most 3 attempts. Delays grow, include a random part, and respect the wait Google asks for |
| Lost work | The answer is saved before Gemini is called. If scoring fails, the reply is `202 PENDING` and sending the answer again retries it |
| One student using everyone's quota | Limits per student and per network address, answered with `429` |
| Running out of database connections | One shared pool per process, with a 5-second wait limit. No connection is held while waiting for Gemini |
| Two requests changing one interview | The session row is locked for a short transaction. Other sessions are not held up |
| Slow lookups | Indexes on a student's sessions and a session's questions |
| Mixing up students | Every lookup checks both the session ID and the student ID from the signed cookie |

All waiting uses async I/O, so one Node.js process can hold many waiting requests.

## Does AI processing block requests?

It never blocks other students. While one request waits for Gemini, the process keeps
serving everyone else, and no database connection or row lock is held. In the
500-student test, routes that do not use AI still answered within 11 ms at p95.

The student who sent the answer does wait for its score. This is deliberate: the next
question depends on that score, so a background job would only move the wait to the
next request. If Gemini cannot answer in time, the request ends with `202 PENDING`
instead of holding on.

## Main trade-off: a queue in memory

The queue lives inside the app process instead of in Redis or a job system.

- **For:** nothing extra to run or pay for, and a student gets the score in the same
  request.
- **Against:** a restart drops waiting requests. No saved data is lost, because
  the answer is already in the database and can be sent again.
- **Against:** each app process has its own queue, rate limits and metrics. With two
  processes, set `GEMINI_MAX_CONCURRENCY` to half in each.

With several app processes, or waits longer than about 30 seconds, the next step
would be a shared job queue with separate workers, and shared rate limits in Redis.

## Settings to choose before going live

- **Gemini quota:** Google limits requests per minute, input tokens per minute and
  requests per day, for the whole project and not per key. See your project's numbers
  at https://aistudio.google.com/rate-limit. `GEMINI_MAX_CONCURRENCY` limits calls
  running at once, not calls per minute. If calls exceed the quota, Google answers
  429 and the app backs off.
- **Database connections:** `DATABASE_POOL_MAX` x number of app processes must stay
  below the database's limit. Render allows 100 on databases with under 8 GB of
  memory ([source](https://render.com/docs/postgresql-creating-connecting)).
- **Hosting:** the design needs one long-running Node.js process, such as a Render
  web service. It does not suit serverless hosting, where each copy would have its own
  queue. A request can take over 30 seconds, so the host must allow that. Render
  allows [100 minutes](https://render.com/docs/render-vs-heroku-comparison).
- **Free hosting:** Render's free web service has 0.1 CPU and 512 MB of memory, and
  sleeps after 15 minutes without visitors
  ([source](https://render.com/docs/free)). That is far less than the computer used
  below, so these results do not apply to it.
- **Visitor addresses:** Render's documentation pages checked did not say how it fills
  in `x-forwarded-for`. After deploying, check the header and set
  `TRUSTED_PROXY_COUNT` to match, or many visitors could share one sign-up limit.

## Watching it run

`GET /api/metrics` reports request counts, error rate, p50/p95/p99 latency, Gemini
latency, queue length, database latency, connections and blocked requests. See
[API.md](API.md#metrics). Every request and Gemini call also writes one JSON log
line, without names, emails or answers.

## Measured results

Measured on 23 December 2026 with k6. Each simulated student took interviews of 3
questions, spending 20 to 40 seconds on each. Students joined over 60 seconds, all
stayed for 120 seconds, and then finished their last interview.

| | 50 students | 100 students | 250 students | 500 students |
| --- | --- | --- | --- | --- |
| Interviews completed | 101 | 204 | 508 | 1,022 |
| Interviews not completed | 0 | 0 | 0 | 0 |
| Failed requests | 0% | 0% | 0% | 0% |
| Wrong or mixed-up data | 0 | 0 | 0 | 0 |
| Requests per second | 4.3 | 8.3 | 20.2 | 40.3 |
| Routes without AI, p95 | 12 ms | 11 ms | 9 ms | 11 ms |
| Routes with AI, p95 | 4.6 s | 4.8 s | 4.7 s | 4.6 s |
| Most Gemini calls at once | 17 | 23 | 49 | 100 (the limit) |
| Most Gemini calls queued | 0 | 0 | 0 | 6 |
| Most database connections | 5 | 6 | 10 | 10 (the limit) |
| Requests seen waiting for a connection | 0 | 0 | 0 | 0 |
| Most app memory | 248 MB | 283 MB | 427 MB | 518 MB |

The simulated Gemini refused about 2% of calls on purpose. The app's own retries
handled all of them. Full results are in `load-tests/results`.

**What this shows:** the app, its queue and PostgreSQL handle 500 students at once
without errors or mixed-up sessions.

**What it does not show:**

- **Gemini was simulated**, with replies of about 2 seconds. The real service may be
  slower, and its quota was not tested.
- **The tests used `GEMINI_MAX_CONCURRENCY=100`.** The default is 8, which suits a small
  quota. At 2 seconds a call, 8 at once allows about 4 calls a second, but the
  500-student test averaged 22. For 500 students, set it to 100 and use a Gemini quota of
  well over 1,300 requests a minute.
- **Everything ran on one laptop** (8 logical CPUs, 16 GB), including k6 and the
  database, so there was no real network delay.
