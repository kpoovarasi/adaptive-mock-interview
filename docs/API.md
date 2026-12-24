# API reference

All bodies are JSON. `POST /api/students` sets a signed, HTTP-only cookie that
identifies the student for 30 days. Every other route requires that cookie and
takes the student from it, never from the request body.

| Route | Request body | Success |
| --- | --- | --- |
| `POST /api/students` | `name`, `email` | 201 (200 if already yours) `{ studentId, name, email }` |
| `POST /api/interviews` | `skills[]` (1-15), `targetRole`, `difficulty`, `questionLimit?` (1-15, default 5) | 201 `{ sessionId, status }` |
| `GET /api/interviews/{sessionId}` | none | 200, see below |
| `POST /api/interviews/{sessionId}/questions` | `questionCount?` (1-5, default 1) | 200 `{ questions[] }` |
| `POST /api/interviews/{sessionId}/answers` | `questionId`, `answerText` (up to 10,000 characters) | 200 or 202, see below |
| `POST /api/interviews/{sessionId}/next-question` | none | 200 `{ nextQuestion, selectedDifficulty, strategy }` |
| `POST /api/interviews/{sessionId}/complete` | `completionReason?` (`QUESTION_LIMIT_REACHED` or `STUDENT_ENDED`) | 200 `{ status, reportId }` |
| `GET /api/reports/{sessionId}` | none | 200 `{ reportId, sessionId, targetRole, questionsAnswered, overallScore, averageScores, strengths[], weakAreas[], suggestions[], generatedAt }` |

`difficulty` is `BEGINNER`, `INTERMEDIATE` or `ADVANCED`. `status` is
`NOT_STARTED`, `IN_PROGRESS`, `COMPLETED` or `FAILED`.

`POST .../questions` starts the interview and usually takes a few seconds because
Gemini writes the questions. The default of 1 leaves the rest to adaptive
follow-ups. `questionCount` is capped at the session's `questionLimit`.

## Next question

The server picks the next question from the session's own scores, so the request
needs no body. `strategy` is `DEEPER`, `FOCUSED`, `SIMPLER` or `NEW_TOPIC`, or
`INITIAL` when the interview has no questions yet. The rules are in the README.

The last answer must be scored first (`EVALUATION_PENDING` otherwise). Once
`questionLimit` questions are answered, the route returns
`QUESTION_LIMIT_REACHED` and the interview should be completed.

## Answer response

```json
{
  "answerId": "uuid",
  "evaluationStatus": "COMPLETED",
  "evaluation": {
    "correctnessScore": 8,
    "depthScore": 6,
    "relevanceScore": 9,
    "totalScore": 7.7,
    "feedback": "The main idea is correct. Add an example to explain the concept.",
    "strengths": ["Correct core definition"],
    "improvementPoints": ["Provide a practical example"]
  }
}
```

The interview page does not show this until the interview is over.

If the AI is unavailable, the status is 202, `evaluationStatus` is `PENDING` and
`evaluation` is null. The answer is saved. Wait for the number of seconds in the
`Retry-After` header, then send the same answer again to retry the scoring.

## Completing an interview

`POST .../complete` saves the report and closes the interview for good. It needs:

- at least one answer (`NO_ANSWERS`), and every answer scored
  (`EVALUATION_PENDING`);
- all `questionLimit` questions answered, or `"completionReason": "STUDENT_ENDED"`
  to finish early (`INTERVIEW_NOT_FINISHED`).

An unanswered question does not count towards the score. If another tab adds an
answer while the report is being written, nothing is saved and the route returns
`SESSION_CHANGED`. After completion, new answers and questions are rejected with
`SESSION_NOT_ACTIVE`.

`averageScores` is `{ correctness, depth, relevance }`.

## Session response

```json
{
  "sessionId": "uuid",
  "status": "IN_PROGRESS",
  "targetRole": "Python Developer",
  "skills": ["Python", "SQL"],
  "startingDifficulty": "BEGINNER",
  "currentDifficulty": "BEGINNER",
  "startedAt": null,
  "completedAt": null,
  "reportId": null,
  "progress": { "answered": 1, "questionLimit": 5, "currentQuestionId": null },
  "questions": [
    {
      "id": "uuid",
      "sequenceNumber": 1,
      "text": "What is Python?",
      "skill": "Python",
      "difficulty": "BEGINNER",
      "questionType": "CONCEPTUAL",
      "answer": {
        "id": "uuid",
        "text": "A programming language",
        "submittedAt": "2026-12-23T10:00:00.000Z",
        "evaluationStatus": "PENDING",
        "evaluation": null
      }
    }
  ]
}
```

`evaluation` has the same fields as in the answer response, and is null while
`evaluationStatus` is `PENDING`.

## Errors

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some of the submitted data is invalid.",
    "details": [{ "field": "email", "message": "Invalid email address" }],
    "requestId": "uuid"
  }
}
```

`details` appears only on validation errors. `requestId` matches the
`x-request-id` response header and the server log line.

| Status | Codes |
| --- | --- |
| 400 | `VALIDATION_ERROR`, `INVALID_JSON` |
| 401 | `UNAUTHENTICATED` |
| 404 | `SESSION_NOT_FOUND`, `QUESTION_NOT_FOUND`, `REPORT_NOT_FOUND` |
| 409 | `EMAIL_IN_USE`, `SESSION_NOT_ACTIVE`, `ALREADY_ANSWERED`, `NOT_CURRENT_QUESTION`, `QUESTION_UNANSWERED`, `EVALUATION_PENDING`, `QUESTION_LIMIT_REACHED`, `NO_ANSWERS`, `INTERVIEW_NOT_FINISHED`, `SESSION_CHANGED` |
| 429 | `RATE_LIMITED` (try again after the `Retry-After` header's seconds) |
| 500 | `INTERNAL_ERROR` |
| 503 | `SERVICE_UNAVAILABLE` (database), `AI_BUSY` (try again after the `Retry-After` header's seconds), `AI_UNAVAILABLE` |

Another student's session returns 404 rather than 403, so the response does not
reveal that the session exists.

## Rate limits

Each limit counts requests in a one-minute window.

| Routes | Counted per | Default |
| --- | --- | --- |
| `questions`, `answers`, `next-question` and `complete`, added together | Student | 30 a minute |
| `POST /api/interviews` | Student | 10 a minute |
| `POST /api/students` | Network address | 600 a minute |

The sign-up limit is high because everyone in a college can share one address.
Every attempt counts, including one that fails.

## Metrics

`GET /api/metrics` is for whoever runs the app. It needs the header
`Authorization: Bearer <METRICS_TOKEN>`. It returns 401 for a wrong token, and 404
if `METRICS_TOKEN` is not set. It contains no student data.

| Field | Contents |
| --- | --- |
| `requests` | Count, count by status, share that failed with 5xx, and p50/p95/p99 time, overall and per route |
| `ai` | Gemini outcomes, call time, time spent in the queue, and calls running and waiting now |
| `database` | Query time, and connections open, idle and waited for |
| `rateLimited` | Requests blocked by each limit |
| `process` | Memory, and how late the server's timers run (high means the CPU is overloaded) |

All times are in milliseconds. Percentiles cover the newest 5,000 timings, or 1,000
for a single route. The numbers are for one app process and start again from zero
when it restarts.

## Retrying safely

- Sending the same answer again returns the original `answerId` and evaluation, or
  retries the scoring if it is still pending. A different
  answer to an answered question returns 409.
- Requesting the first questions again returns the existing ones.
- Two simultaneous requests for the next question create one question, and both
  return it. Asking again before answering it returns `QUESTION_UNANSWERED`.
- Completing a completed interview returns the existing report ID.

## Identity limitations

Students are not asked to prove that they own an email address. An email that is
already registered returns 409 unless the request carries that student's cookie,
so knowing someone's email does not give access to their interviews. A student
who loses the cookie cannot get back into the same account.
