import { randomUUID } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

// Low limits, set before the app code reads them.
vi.hoisted(() => {
  process.env.RATE_LIMIT_AI_PER_MINUTE = "3";
  process.env.RATE_LIMIT_INTERVIEWS_PER_MINUTE = "2";
  process.env.RATE_LIMIT_SIGNUPS_PER_MINUTE = "2";
});

import { POST as postAnswer } from "@/app/api/interviews/[sessionId]/answers/route";
import { POST as postComplete } from "@/app/api/interviews/[sessionId]/complete/route";
import { POST as postNext } from "@/app/api/interviews/[sessionId]/next-question/route";
import { POST as postQuestions } from "@/app/api/interviews/[sessionId]/questions/route";
import { POST as postInterview } from "@/app/api/interviews/route";
import { GET as getMetrics } from "@/app/api/metrics/route";
import { POST as postStudent } from "@/app/api/students/route";
import { COOKIE_NAME, createToken } from "@/lib/auth";
import { db } from "@/lib/db";

type Handler = (
  request: NextRequest,
  context: { params: Promise<{ sessionId: string }> },
) => Promise<NextResponse>;

const run = randomUUID();
let alice: string;
let bob: string;

async function call(handler: Handler, headers: Record<string, string>, body: object = {}) {
  const request = new NextRequest("http://localhost/api/test", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const response = await handler(request, { params: Promise.resolve({ sessionId: randomUUID() }) });
  return { status: response.status, body: await response.json(), headers: response.headers };
}
const as = (studentId: string) => ({ cookie: `${COOKIE_NAME}=${createToken(studentId)}` });

beforeAll(async () => {
  const create = (name: string) =>
    db.student.create({ data: { name, email: `${name}-limits-${run}@example.com` } });
  [alice, bob] = (await Promise.all([create("alice"), create("bob")])).map((s) => s.id);
});

afterAll(async () => {
  await db.student.deleteMany({ where: { email: { contains: run } } });
  await db.$disconnect();
});

afterEach(() => vi.unstubAllEnvs());

it("shares one limit across all AI routes, for each student", async () => {
  // These interviews do not exist, but the attempts still count.
  for (const handler of [postQuestions, postAnswer, postNext]) {
    expect((await call(handler, as(alice))).status).not.toBe(429);
  }
  for (const handler of [postQuestions, postAnswer, postNext, postComplete]) {
    const blocked = await call(handler, as(alice));
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    const wait = Number(blocked.headers.get("retry-after"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(60);
  }
  expect((await call(postNext, as(bob))).status).toBe(404); // Bob is not affected
});

it("limits new interviews for each student", async () => {
  const profile = { skills: ["SQL"], targetRole: "Analyst", difficulty: "BEGINNER" };
  const statuses = [];
  for (let n = 0; n < 3; n++) statuses.push((await call(postInterview, as(alice), profile)).status);
  expect(statuses).toEqual([201, 201, 429]);
  expect((await call(postInterview, as(bob), profile)).status).toBe(201);
});

it("limits sign-ups for each network address", async () => {
  const signUp = (n: number, address: string) =>
    call(
      postStudent,
      { "x-forwarded-for": address },
      { name: "Test", email: `signup${n}-${run}@example.com` },
    );
  expect((await signUp(1, "203.0.113.1")).status).toBe(201);
  expect((await signUp(2, "203.0.113.1")).status).toBe(201);
  expect((await signUp(3, "203.0.113.1")).status).toBe(429);
  expect((await signUp(4, "9.9.9.9, 203.0.113.1")).status).toBe(429); // a made-up first address
  expect((await signUp(5, "203.0.113.2")).status).toBe(201);
});

it("shows metrics only with the right token", async () => {
  const get = (authorization?: string) =>
    getMetrics(
      new NextRequest("http://localhost/api/metrics", {
        headers: authorization ? { authorization } : {},
      }),
    );
  vi.stubEnv("METRICS_TOKEN", "");
  expect((await get("Bearer ")).status).toBe(404);

  vi.stubEnv("METRICS_TOKEN", "a-test-token");
  expect((await get()).status).toBe(401);
  expect((await get("Bearer wrong")).status).toBe(401);

  const response = await get("Bearer a-test-token");
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.rateLimited).toMatchObject({ ai: 4, interview: 1, signup: 2 });
  expect(body.requests.byStatus["429"]).toBe(7);
  expect(body.database.queryLatencyMs.count).toBeGreaterThan(0);
  expect(body.database.pool).toMatchObject({ max: 10, waiting: 0 });
  expect(body.ai.queue).toEqual({ active: 0, waiting: 0, maxActive: 8, maxWaiting: 200 });
  expect(JSON.stringify(body)).not.toContain(run); // no student details
});
