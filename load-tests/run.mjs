// Runs one load test and saves the result in load-tests/results.
//
//   npm run build
//   npm run test:load -- --vus 50
//
// The app, its queue and PostgreSQL are real. Gemini is replaced by
// fake-gemini.mjs, so no real quota is used.
import "dotenv/config";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, existsSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { startFakeGemini } from "./fake-gemini.mjs";

const { values: options } = parseArgs({
  options: {
    vus: { type: "string", default: "50" }, // students at once
    concurrency: { type: "string", default: "100" }, // GEMINI_MAX_CONCURRENCY
    queue: { type: "string", default: "200" }, // GEMINI_MAX_QUEUE
    pool: { type: "string", default: "10" }, // DATABASE_POOL_MAX
    "ramp-up": { type: "string", default: "60s" },
    hold: { type: "string", default: "120s" },
    "ramp-down": { type: "string", default: "30s" },
    port: { type: "string", default: "3200" },
    name: { type: "string" },
  },
});
const name = options.name ?? `${options.vus}-students`;
const k6 = process.env.K6_PATH || "k6";
const baseUrl = `http://127.0.0.1:${options.port}`;

function stop(message) {
  console.error(message);
  process.exit(1);
}

// Safety: thousands of fake rows must never reach a real database.
const databaseUrl = process.env.LOAD_DATABASE_URL;
if (!databaseUrl) stop("LOAD_DATABASE_URL is not set. See .env.example.");
const { hostname, pathname } = new URL(databaseUrl);
if (!["localhost", "127.0.0.1"].includes(hostname) || !pathname.endsWith("_load")) {
  stop("LOAD_DATABASE_URL must be a database on this computer with a name ending in _load.");
}
if (!existsSync(".next/BUILD_ID")) stop('Run "npm run build" first.');
let k6Version;
try {
  k6Version = execFileSync(k6, ["version"], { encoding: "utf8" }).trim();
} catch {
  stop("k6 was not found. Install it, or set K6_PATH to the full path of k6.exe.");
}
if (await fetch(baseUrl).then(() => true, () => false)) {
  stop(`Port ${options.port} is already in use. Choose another with --port.`);
}

const node = (args, env) => ({ command: process.execPath, args, env: { ...process.env, ...env } });
const migrate = node(["node_modules/prisma/build/index.js", "migrate", "deploy"], {
  DATABASE_URL: databaseUrl,
});
execFileSync(migrate.command, migrate.args, { env: migrate.env, stdio: "ignore" });

const gemini = await startFakeGemini();
const metricsToken = randomBytes(16).toString("hex");
const appLog = join(os.tmpdir(), `load-test-${name}.log`);
const start = node(["node_modules/next/dist/bin/next", "start", "-p", options.port], {
  DATABASE_URL: databaseUrl,
  DATABASE_POOL_MAX: options.pool,
  GEMINI_API_KEY: "fake-key-for-load-test",
  GEMINI_BASE_URL: gemini.url,
  GEMINI_MAX_CONCURRENCY: options.concurrency,
  GEMINI_MAX_QUEUE: options.queue,
  METRICS_TOKEN: metricsToken,
  SESSION_SECRET: randomBytes(32).toString("hex"),
});
const app = spawn(start.command, start.args, { env: start.env });
const log = createWriteStream(appLog);
app.stdout.pipe(log, { end: false });
app.stderr.pipe(log, { end: false });

let test;
const stopAll = () => {
  test?.kill();
  app.kill();
  gemini.stop();
};
process.on("SIGINT", () => {
  stopAll();
  process.exit(130);
});

const readMetrics = async () => {
  const response = await fetch(`${baseUrl}/api/metrics`, {
    headers: { authorization: `Bearer ${metricsToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Metrics returned ${response.status}`);
  return response.json();
};

try {
  for (let tries = 0; ; tries++) {
    if (await readMetrics().then(() => true, () => false)) break;
    if (tries === 60) throw new Error(`The app did not start. See ${appLog}`);
    await sleep(500);
  }

  // Read the app's metrics every second, and keep the highest values.
  const peak = {};
  const note = (key, value) => (peak[key] = Math.max(peak[key] ?? 0, value));
  let cpu = os.cpus();
  let missedReadings = 0;
  const sample = async () => {
    const before = cpu;
    cpu = os.cpus();
    const total = (list, pickTimes) => list.reduce((sum, c) => sum + pickTimes(c.times), 0);
    const all = (t) => t.user + t.nice + t.sys + t.idle + t.irq;
    const idle = total(cpu, (t) => t.idle) - total(before, (t) => t.idle);
    const elapsed = total(cpu, all) - total(before, all);
    if (elapsed > 0) note("computerCpuPercent", Math.round(100 * (1 - idle / elapsed)));
    try {
      const m = await readMetrics();
      note("geminiCallsActive", m.ai.queue.active);
      note("geminiCallsQueued", m.ai.queue.waiting);
      note("databaseConnections", m.database.pool.open);
      note("requestsWaitingForConnection", m.database.pool.waiting);
      note("appMemoryMb", m.process.memoryMb);
      note("eventLoopDelayP99Ms", m.process.eventLoopDelayP99Ms);
    } catch {
      missedReadings++;
    }
  };

  console.log(`Testing ${options.vus} students. App log: ${appLog}`);
  const startedAt = new Date();
  const summaryFile = join(os.tmpdir(), `load-test-${name}.json`);
  test = spawn(k6, ["run", "--quiet", "--no-usage-report", "load-tests/interview.js"], {
    stdio: "inherit",
    env: {
      ...process.env,
      BASE_URL: baseUrl,
      VUS: options.vus,
      RAMP_UP: options["ramp-up"],
      HOLD: options.hold,
      RAMP_DOWN: options["ramp-down"],
      RUN_ID: `load-${Date.now()}`,
      SUMMARY_FILE: summaryFile,
    },
  });
  let running = true;
  const finished = new Promise((resolve, reject) => {
    test.on("error", reject);
    test.on("exit", (code) => {
      running = false;
      resolve(code);
    });
  });
  while (running) {
    await sample();
    await Promise.race([finished, sleep(1_000)]);
  }
  const exitCode = await finished;
  // k6 uses 99 for "finished, but a goal was missed". That is still a result.
  if (exitCode !== 0 && exitCode !== 99) throw new Error(`k6 stopped with code ${exitCode}`);

  const { metrics, state } = JSON.parse(readFileSync(summaryFile, "utf8"));
  const value = (metric, key) => metrics[metric]?.values[key] ?? 0;
  const timing = (metric) =>
    Object.fromEntries(
      ["p(50)", "p(95)", "p(99)", "max"].map((p) => [
        p.replace(/[()]/g, ""),
        Math.round(value(metric, p)),
      ]),
    );
  const result = {
    name,
    startedAt: startedAt.toISOString(),
    settings: {
      students: Number(options.vus),
      rampUp: options["ramp-up"],
      hold: options.hold,
      rampDown: options["ramp-down"],
      geminiConcurrency: Number(options.concurrency),
      geminiQueue: Number(options.queue),
      databasePool: Number(options.pool),
      gemini: "simulated",
    },
    environment: {
      note: "k6, the app, PostgreSQL and the fake Gemini all ran on this one computer",
      cpu: os.cpus()[0].model.trim(),
      logicalCpus: os.cpus().length,
      memoryGb: Math.round(os.totalmem() / 1024 ** 3),
      os: `${os.type()} ${os.release()}`,
      node: process.version,
      k6: k6Version,
    },
    results: {
      durationSeconds: Math.round(state.testRunDurationMs / 1000),
      mostStudentsAtOnce: value("vus_max", "max"),
      requests: value("http_reqs", "count"),
      requestsPerSecond: Number(value("http_reqs", "rate").toFixed(1)),
      errorRatePercent: Number((100 * value("http_req_failed", "rate")).toFixed(2)),
      interviewsCompleted: value("interviews_completed", "count"),
      interviewsNotCompleted: value("interviews_finished", "fails"),
      wrongData: value("wrong_data", "count"),
      retriesByReason: Object.fromEntries(
        ["202", "429", "503", "other"].map((r) => [r, value(`retries{reason:${r}}`, "count")]),
      ),
      latencyMs: {
        allRequests: timing("http_req_duration"),
        dataRoutes: timing("http_req_duration{kind:data}"),
        pages: timing("http_req_duration{kind:page}"),
        aiRoutes: timing("http_req_duration{kind:ai}"),
        aiStepIncludingRetries: timing("ai_step_with_retries"),
      },
      goalsMissed: Object.entries(metrics)
        .filter(([, m]) => Object.values(m.thresholds ?? {}).some((t) => !t.ok))
        .map(([metric, m]) => `${metric}: ${Object.keys(m.thresholds).join(", ")}`),
    },
    fakeGemini: {
      calls: gemini.stats.calls,
      overloadedReplies: gemini.stats.overloaded,
      mostCallsAtOnce: gemini.stats.mostActive,
    },
    appPeaks: { ...peak, missedReadings },
    appMetricsAtEnd: await readMetrics(),
  };

  const file = join("load-tests", "results", `${name}.json`);
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({ ...result.results, ...result.appPeaks }, null, 2));
  console.log(`Saved ${file}`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  stopAll();
  log.end();
}
