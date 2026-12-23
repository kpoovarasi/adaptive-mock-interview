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
| `POST /api/interviews/{sessionId}/answers` | `questionId`, `answerText` (up to 10,000 characters) | 202 `{ answerId, evaluationStatus }` |
| `POST /api/interviews/{sessionId}/next-question` | none | Not built yet |
| `POST /api/interviews/{sessionId}/complete` | `completionReason?` (`QUESTION_LIMIT_REACHED` or `STUDENT_ENDED`) | 200 `{ status, reportId }` |
| `GET /api/reports/{sessionId}` | none | 200 `{ reportId, sessionId, overallScore, strengths[], weakAreas[], suggestions[], generatedAt }` |

`difficulty` is `BEGINNER`, `INTERMEDIATE` or `ADVANCED`. `status` is
`NOT_STARTED`, `IN_PROGRESS`, `COMPLETED` or `FAILED`.

**Not built yet:** creating questions, evaluating answers, choosing the next
question and creating reports need Gemini. Until then those routes run all their
checks and then return `503 AI_UNAVAILABLE`, and answers stay `PENDING`.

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
        "evaluation": null
      }
    }
  ]
}
```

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
| 409 | `EMAIL_IN_USE`, `SESSION_NOT_ACTIVE`, `ALREADY_ANSWERED`, `NOT_CURRENT_QUESTION`, `QUESTION_UNANSWERED`, `EVALUATION_PENDING`, `QUESTION_LIMIT_REACHED`, `NO_ANSWERS` |
| 500 | `INTERNAL_ERROR` |
| 503 | `SERVICE_UNAVAILABLE` (database), `AI_BUSY` (try again after the `Retry-After` header's seconds), `AI_UNAVAILABLE` |

Another student's session returns 404 rather than 403, so the response does not
reveal that the session exists. Rate limiting (429) is not built yet.

## Retrying safely

- Sending the same answer again returns the original `answerId`. A different
  answer to an answered question returns 409.
- Requesting the first questions again returns the existing ones.
- Completing a completed interview returns the existing report ID.

## Identity limitations

Students are not asked to prove that they own an email address. An email that is
already registered returns 409 unless the request carries that student's cookie,
so knowing someone's email does not give access to their interviews. A student
who loses the cookie cannot get back into the same account.
