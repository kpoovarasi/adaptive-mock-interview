// A k6 script: each virtual user (VU) is one student taking interviews.
// Start it with "npm run test:load", which also sets up everything it needs.
import { check, group, sleep } from "k6";
import exec from "k6/execution";
import http from "k6/http";
import { Counter, Rate, Trend } from "k6/metrics";

const BASE_URL = __ENV.BASE_URL;
const VUS = Number(__ENV.VUS);
const QUESTIONS = 3;
const THINK_SECONDS = [20, 40]; // reading the question and writing an answer
const MAX_TRIES = 6; // a student who gives up after this many tries

const finished = new Rate("interviews_finished"); // finished / started
const interviews = new Counter("interviews_completed");
const wrongData = new Counter("wrong_data"); // someone else's data, or a wrong value
const retries = new Counter("retries"); // tagged with the reason
const stepTime = new Trend("ai_step_with_retries", true); // what the student really waits

export const options = {
  scenarios: {
    students: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: __ENV.RAMP_UP, target: VUS },
        { duration: __ENV.HOLD, target: VUS },
        { duration: __ENV.RAMP_DOWN, target: 0 },
      ],
      // Let students finish the interview they are in.
      gracefulRampDown: "240s",
      gracefulStop: "240s",
    },
  },
  // The goals. A threshold is also what makes k6 report each kind separately.
  thresholds: {
    http_req_failed: ["rate<0.01"],
    "http_req_duration{kind:data}": ["p(95)<500"],
    "http_req_duration{kind:page}": ["p(95)<1000"],
    "http_req_duration{kind:ai}": ["p(95)<10000"],
    "http_reqs{kind:ai}": ["count>0"],
    interviews_finished: ["rate>0.99"],
    wrong_data: ["count==0"],
    "retries{reason:202}": ["count>=0"],
    "retries{reason:429}": ["count>=0"],
    "retries{reason:503}": ["count>=0"],
    "retries{reason:other}": ["count>=0"],
  },
  summaryTrendStats: ["avg", "p(50)", "p(95)", "p(99)", "max"],
};

// Each VU has its own copy of these.
let cookie = "";
let number = 0;

function send(method, path, body, kind) {
  return http.request(method, BASE_URL + path, body ? JSON.stringify(body) : null, {
    headers: { "content-type": "application/json", cookie },
    // One name per route, so IDs do not create thousands of groups.
    tags: { kind, name: path.replace(/[0-9a-f-]{36}/, "[id]") },
    timeout: "60s",
  });
}
const page = (path) => check(send("GET", path, null, "page"), { "page loads": (r) => r.status === 200 });

/** Sends an AI request. If the server says "try again", waits as asked, like the app does. */
function askAi(path, body) {
  const startedAt = Date.now();
  for (let tries = 1; tries <= MAX_TRIES; tries++) {
    const response = send("POST", path, body, "ai");
    if (response.status === 200) {
      stepTime.add(Date.now() - startedAt);
      return response.json();
    }
    const known = [202, 429, 503].includes(response.status);
    retries.add(1, { reason: known ? String(response.status) : "other" });
    if (tries < MAX_TRIES) sleep((Number(response.headers["Retry-After"]) || 5) + Math.random());
  }
  return null;
}

/** Signs up once per VU. The cookie is sent by hand: it is marked Secure, and the test uses http. */
function signUp() {
  const id = `${__ENV.RUN_ID}-${exec.vu.idInTest}`;
  const response = send("POST", "/api/students", { name: `Student ${id}`, email: `${id}@example.com` }, "data");
  const value = response.cookies.student_session;
  if (response.status === 201 && value) cookie = `student_session=${value[0].value}`;
  return cookie !== "";
}

function interview() {
  if (!cookie) {
    page("/start");
    if (!signUp()) return false;
  }

  const skill = `Skill ${exec.vu.idInTest}`; // only this student has this skill
  const created = send(
    "POST",
    "/api/interviews",
    { skills: [skill], targetRole: "Developer", difficulty: "INTERMEDIATE", questionLimit: QUESTIONS },
    "data",
  );
  if (created.status !== 201) return false;
  const { sessionId } = created.json();
  const api = `/api/interviews/${sessionId}`;

  page(`/interview/${sessionId}`);
  let next = askAi(`${api}/questions`, {});
  let question = next && next.questions[0];
  const answers = [];

  for (let n = 1; question; n++) {
    if (question.skill !== skill || question.sequenceNumber !== n) wrongData.add(1);
    sleep(THINK_SECONDS[0] + Math.random() * (THINK_SECONDS[1] - THINK_SECONDS[0]));

    const answerText = `Answer ${n} from student ${exec.vu.idInTest}, interview ${number}. ${"It depends. ".repeat(30)}`.trim();
    const scored = askAi(`${api}/answers`, { questionId: question.id, answerText });
    if (!scored) return false;
    answers.push(answerText);
    if (n === QUESTIONS) break;

    next = askAi(`${api}/next-question`, {});
    question = next && next.nextQuestion;
  }
  if (answers.length < QUESTIONS) return false;

  if (!askAi(`${api}/complete`, {})) return false;
  page(`/report/${sessionId}`);
  const report = send("GET", `/api/reports/${sessionId}`, null, "data");
  const saved = send("GET", api, null, "data");
  if (report.status !== 200 || saved.status !== 200) return false;

  // Everything saved must be this student's own answers, in order.
  const savedAnswers = saved.json().questions.map((q) => q.answer && q.answer.text);
  if (JSON.stringify(savedAnswers) !== JSON.stringify(answers)) wrongData.add(1);
  if (report.json().questionsAnswered !== QUESTIONS) wrongData.add(1);
  return true;
}

export default function student() {
  number++;
  let ok = false;
  group("interview", () => {
    ok = interview();
  });
  finished.add(ok);
  if (ok) interviews.add(1);
  else sleep(5); // do not start again instantly after a failure
}

export function handleSummary(data) {
  return { [__ENV.SUMMARY_FILE]: JSON.stringify(data) };
}
