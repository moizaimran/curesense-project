// =============================================================================
// Backend/scripts/load-test.js — a simple load test with no extra tools.
//
// Many simulated users hit the API at the same time, each looping through what
// real users do most: sign in → read their appointment → read the AI report →
// send a chat message → list notifications. Prints response times (p50/p95/p99)
// and errors per step, and exits non-zero if the targets below are missed.
//
//   # against a local test server with seeded data (safe — in-memory database):
//   LOAD_TEST=1 PORT=5055 node scripts/e2e-system-server.js &   # wait for "seeded"
//   node scripts/load-test.js --users 50 --seconds 30
//
//   # against a staging server (NEVER production — it writes chat messages):
//   node scripts/load-test.js --url https://api.staging.example --seed seed.json --users 100
//
// The seed file is the JSON written by e2e-system-server.js (accounts + ids).
// Sign-in (20 / 15 min) and writes (60 / 15 min) are rate-limited PER IP. Real
// users come from many IPs; one machine would just measure the limiter. So:
// sign in once per role and share the session, and start the disposable test
// server with LOAD_TEST=1 (limits off). On staging, expect 429s past those limits.
// =============================================================================
const fs   = require("fs");
const path = require("path");

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) =>
  (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "true"]] : acc), []));

const BASE    = (args.url || "http://localhost:5055").replace(/\/+$/, "");
const USERS   = Number(args.users || 25);
const SECONDS = Number(args.seconds || 20);
const SEED    = JSON.parse(fs.readFileSync(args.seed || path.join(__dirname, "..", ".e2e-seed.json"), "utf8"));

// Targets for a single small server (adjust for your hardware)
const TARGET_P95_MS   = Number(args.p95 || 800);
const TARGET_ERROR_PC = Number(args.errors || 1);

const stats = {};
function record(step, ms, ok) {
  const s = (stats[step] ||= { times: [], errors: 0 });
  s.times.push(ms);
  if (!ok) s.errors += 1;
}

async function call(step, method, url, { token, body } = {}) {
  const t0 = performance.now();
  let res;
  try {
    res = await fetch(BASE + url, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const ok = res.status < 400;
    record(step, performance.now() - t0, ok);
    return ok ? res.json().catch(() => ({})) : null;
  } catch {
    record(step, performance.now() - t0, false);
    return null;
  }
}

// Setup: one sign-in per role (sign-in is rate-limited per IP; real users come
// from many IPs), and the admin approves the seeded booking so the doctor may
// open its report and both sides may chat.
async function setup() {
  const signIn = async (email) => (await call("sign in", "POST", "/api/auth/login", { body: { email, password: SEED.password } }))?.access_token;
  const [admin, doctor, patient] = [await signIn(SEED.admin.email), await signIn(SEED.doctor.email), await signIn(SEED.patient.email)];
  if (!admin || !doctor || !patient) throw new Error("Sign-in failed during setup (rate-limited? start the test server with LOAD_TEST=1)");
  const appt = await call("setup: approve booking", "GET", `/api/appointments/${SEED.appointmentId}`, { token: patient });
  if (appt?.status === "pending_admin_review") {
    await call("setup: approve booking", "PATCH", `/api/appointments/admin/${SEED.appointmentId}/review`, { token: admin, body: { decision: "approve" } });
  }
  return { doctor, patient };
}

async function virtualUser(i, deadline, tokens) {
  const asDoctor = i % 2 === 0;
  const token = asDoctor ? tokens.doctor : tokens.patient;
  let n = 0;
  while (Date.now() < deadline) {
    await call("open appointment", "GET", `/api/appointments/${SEED.appointmentId}`, { token });
    if (asDoctor) await call("open AI report", "GET", `/api/reports/${SEED.reportId}`, { token });
    await call("send chat message", "POST", `/api/appointments/${SEED.appointmentId}/queries`, {
      token, body: { message: `load test ${i}-${n++}`, client_id: `lt-${i}-${n}-${Date.now()}` },
    });
    if (asDoctor) await call("notifications", "GET", "/api/notifications?limit=20", { token });
    await new Promise((r) => setTimeout(r, 200 + Math.random() * 300)); // think time
  }
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;

(async () => {
  console.log(`Load test: ${USERS} users for ${SECONDS}s against ${BASE}\n`);
  const deadline = Date.now() + SECONDS * 1000;
  const tokens = await setup();
  await Promise.all(Array.from({ length: USERS }, (_, i) => virtualUser(i, deadline, tokens)));

  let failed = false;
  const rows = Object.entries(stats).map(([step, s]) => {
    const t = [...s.times].sort((a, b) => a - b);
    const errorPc = (s.errors / t.length) * 100;
    const p95 = pct(t, 95);
    const ok = p95 <= TARGET_P95_MS && errorPc <= TARGET_ERROR_PC;
    if (!ok) failed = true;
    return { step, requests: t.length, "p50 ms": Math.round(pct(t, 50)), "p95 ms": Math.round(p95), "p99 ms": Math.round(pct(t, 99)), "errors %": errorPc.toFixed(1), ok: ok ? "✓" : "✗" };
  });
  console.table(rows);
  const total = rows.reduce((n, r) => n + r.requests, 0);
  console.log(`\n${total} requests in ${SECONDS}s (${(total / SECONDS).toFixed(1)}/s). Targets: p95 ≤ ${TARGET_P95_MS} ms, errors ≤ ${TARGET_ERROR_PC}%.`);
  console.log(failed ? "RESULT: targets missed" : "RESULT: all targets met");
  process.exit(failed ? 1 : 0);
})();
