import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import readings from "../data/readings-plan.json" with { type: "json" };
import announcements from "../data/announcements-2026.json" with { type: "json" };
import { createWorker, getAllowedOrigin, validateSubscription } from "../worker/src/api.js";
import { buildNotification, getScheduleSlot, SCHEDULE_KEYS } from "../worker/src/schedule.js";

const PAGES_ORIGIN = "https://seishotsudoku-next.pages.dev";
const validSubscription = {
  endpoint: "https://push.example.test/subscription/123",
  keys: {
    p256dh: "A".repeat(65),
    auth: "B".repeat(22),
  },
};

function createMemoryRepository({ rateLimitResults = [] } = {}) {
  const subscriptions = new Map();
  const deliveries = new Set();
  const rateLimitCalls = [];
  return {
    subscriptions,
    deliveries,
    rateLimitCalls,
    async checkRateLimit(...args) {
      rateLimitCalls.push(args);
      return rateLimitResults.length ? rateLimitResults.shift() : true;
    },
    async subscribe(value) { subscriptions.set(value.endpoint, { id: 1, ...value, active: true }); },
    async unsubscribe(endpoint) {
      const item = subscriptions.get(endpoint);
      if (item) item.active = false;
      return Boolean(item);
    },
    async listActiveSubscriptions() { return [...subscriptions.values()].filter((item) => item.active); },
    async getActiveSubscriptionById(id) {
      return [...subscriptions.values()].find((item) => item.id === id && item.active) ?? null;
    },
    async deactivate(id) {
      const item = [...subscriptions.values()].find((value) => value.id === id);
      if (item) item.active = false;
    },
    async claimDelivery(date, scheduleKey) {
      const key = `${date}:${scheduleKey}`;
      if (deliveries.has(key)) return false;
      deliveries.add(key);
      return true;
    },
    async completeDelivery(date, scheduleKey, counts) { this.lastDelivery = { date, scheduleKey, counts }; },
  };
}

function createTestWorker(repository, pushSender = async () => ({ ok: true, status: 201 })) {
  return createWorker({
    plan: readings.plan,
    announcements: announcements.announcements,
    repositoryFactory: () => repository,
    pushSender,
  });
}

function apiRequest(path, body, origin = PAGES_ORIGIN) {
  return new Request(`https://api.example.test${path}`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.1" },
    body: JSON.stringify(body),
  });
}

function adminRequest({ method = "POST", body = { subscriptionId: 1 }, token } = {}) {
  const headers = { "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.10" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request("https://api.example.test/admin/test-push", {
    method,
    headers,
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
}

test("PRSはBible.comと独立した通常の外部リンクである", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(app, /createExternalLink\(link\.bibleUrl,[\s\S]*createExternalLink\(link\.prsUrl/);
  assert.match(app, /anchor\.target = "_blank"/);
  assert.match(app, /anchor\.rel = "noopener noreferrer"/);
  assert.doesNotMatch(app, /window\.location\s*=.*prs|location\.href\s*=.*prs/i);
});

test("購読登録・解除とendpoint重複防止", async () => {
  const repository = createMemoryRepository();
  const worker = createTestWorker(repository);
  let response = await worker.fetch(apiRequest("/subscribe", { ...validSubscription, name: "端末" }), { PAGES_ORIGIN });
  assert.equal(response.status, 201);
  response = await worker.fetch(apiRequest("/subscribe", validSubscription), { PAGES_ORIGIN });
  assert.equal(response.status, 201);
  assert.equal(repository.subscriptions.size, 1);
  response = await worker.fetch(apiRequest("/unsubscribe", { endpoint: validSubscription.endpoint }), { PAGES_ORIGIN });
  assert.equal(response.status, 200);
  assert.equal(repository.subscriptions.get(validSubscription.endpoint).active, false);

  const migration = await readFile(new URL("../worker/migrations/0001_push_subscriptions.sql", import.meta.url), "utf8");
  assert.match(migration, /endpoint TEXT NOT NULL UNIQUE/);
});

test("許可以外のOriginをCORSで拒否しlocalhostは許可する", async () => {
  const worker = createTestWorker(createMemoryRepository());
  const rejected = await worker.fetch(apiRequest("/subscribe", validSubscription, "https://evil.example"), { PAGES_ORIGIN });
  assert.equal(rejected.status, 403);
  assert.equal(getAllowedOrigin("http://localhost:4173", PAGES_ORIGIN), "http://localhost:4173");
  assert.equal(getAllowedOrigin("http://127.0.0.1:8787", PAGES_ORIGIN), "http://127.0.0.1:8787");
});

test("不正な購読入力を拒否する", async () => {
  const worker = createTestWorker(createMemoryRepository());
  const response = await worker.fetch(apiRequest("/subscribe", { endpoint: "http://unsafe.test", keys: {} }), { PAGES_ORIGIN });
  assert.equal(response.status, 400);
  assert.equal(validateSubscription({ ...validSubscription, keys: { p256dh: "bad", auth: "bad" } }), null);
});

test("VAPID秘密鍵を設定ファイルやフロントエンドへ含めない", async () => {
  const files = ["../index.html", "../app.js", "../worker/wrangler.toml"];
  for (const file of files) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /VAPID_PRIVATE_KEY\s*=\s*["'][A-Za-z0-9_-]+/);
  }
  const wrangler = await readFile(new URL("../worker/wrangler.toml", import.meta.url), "utf8");
  assert.match(wrangler, /wrangler secret put VAPID_PRIVATE_KEY/);
});

test("Asia/Tokyoの日付で当日の読書箇所と2026年案内を作る", () => {
  const result = buildNotification(readings.plan, announcements.announcements, new Date("2026-07-20T15:30:00Z"));
  assert.equal(result.date.ymd, "2026-07-21");
  assert.match(result.payload.body, /ホセア8-14/);
});

test("毎日6:30、月〜土12:00、日曜13:00をJSTで判定する", () => {
  assert.equal(getScheduleSlot(new Date("2026-07-20T21:30:00Z")), SCHEDULE_KEYS.MORNING);
  assert.equal(getScheduleSlot(new Date("2026-07-20T03:00:00Z")), SCHEDULE_KEYS.NOON);
  assert.equal(getScheduleSlot(new Date("2026-07-25T03:00:00Z")), SCHEDULE_KEYS.NOON);
  assert.equal(getScheduleSlot(new Date("2026-07-26T04:00:00Z")), SCHEDULE_KEYS.SUNDAY);
  assert.equal(getScheduleSlot(new Date("2026-07-26T03:00:00Z")), null);
});

test("配信履歴により同じ枠の二重配信を防ぐ", async () => {
  const repository = createMemoryRepository();
  await repository.subscribe({ id: 1, ...validSubscription, active: true });
  let sends = 0;
  const worker = createTestWorker(repository, async () => { sends += 1; return { ok: true, status: 201 }; });
  const controller = { scheduledTime: Date.parse("2026-07-20T21:30:00Z") };
  await worker.scheduled(controller, {});
  await worker.scheduled(controller, {});
  assert.equal(sends, 1);
});

test("404/410になった購読を無効化する", async () => {
  const repository = createMemoryRepository();
  await repository.subscribe({ id: 1, ...validSubscription, active: true });
  const worker = createTestWorker(repository, async () => ({ ok: false, status: 410 }));
  await worker.scheduled({ scheduledTime: Date.parse("2026-07-20T21:30:00Z") }, {});
  assert.equal(repository.subscriptions.get(validSubscription.endpoint).active, false);
});

test("通知許可はボタン操作時だけ要求し、秘密値や個人メールを公開設定へ含めない", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const publicConfig = await readFile(new URL("../public-config.js", import.meta.url), "utf8");
  const wrangler = await readFile(new URL("../worker/wrangler.toml", import.meta.url), "utf8");
  assert.match(html, /ENABLE_PUSH: isCloudflarePages/);
  assert.match(publicConfig, /seishotsudoku-next-api\.yoshisan-teru\.workers\.dev/);
  assert.doesNotMatch(`${html}\n${app}\n${publicConfig}`, /seishotsudoku-push\.teruntyo\.workers\.dev/);
  assert.doesNotMatch(`${html}\n${app}\n${publicConfig}\n${wrangler}`, /VAPID_PRIVATE_KEY\s*=/);
  assert.doesNotMatch(wrangler, /@gmail\.com/);
  assert.match(wrangler, /required = \["VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "ADMIN_TOKEN"\]/);
  assert.match(wrangler, /crons = \["30 21 \* \* \*", "0 3 \* \* MON-SAT", "0 4 \* \* SUN"\]/);
  assert.match(app, /const ENABLE_PUSH = config\.ENABLE_PUSH === true && Boolean\(PUSH_API_BASE\) && Boolean\(VAPID_PUBLIC_KEY\)/);
  assert.match(app, /fetch\(`\$\{PUSH_API_BASE\}\/subscribe`/);
  assert.equal((app.match(/Notification\.requestPermission\(\)/g) ?? []).length, 1);
  assert.match(app, /async function togglePush\(\)[\s\S]*Notification\.requestPermission\(\)/);
  assert.doesNotMatch(app.match(/async function init\(\)[\s\S]*?\n}/)?.[0] ?? "", /requestPermission/);
});

test("管理Token未設定、不正Token、GETによるテスト送信を拒否する", async () => {
  const repository = createMemoryRepository();
  const worker = createTestWorker(repository);
  assert.equal((await worker.fetch(adminRequest(), {})).status, 404);
  assert.equal((await worker.fetch(adminRequest({ token: "wrong-token" }), { ADMIN_TOKEN: "expected-token" })).status, 401);
  assert.equal((await worker.fetch(adminRequest({ method: "GET", token: "expected-token" }), { ADMIN_TOKEN: "expected-token" })).status, 405);
});

test("指定されたactive購読1件だけへテスト通知を送信する", async () => {
  const repository = createMemoryRepository();
  repository.subscriptions.set("active-one", { id: 1, endpoint: "active-one", p256dh: "p", auth: "a", active: true });
  repository.subscriptions.set("active-two", { id: 2, endpoint: "active-two", p256dh: "p", auth: "a", active: true });
  repository.subscriptions.set("inactive", { id: 3, endpoint: "inactive", p256dh: "p", auth: "a", active: false });
  const sent = [];
  const worker = createTestWorker(repository, async (subscription, payload) => {
    sent.push({ id: subscription.id, payload });
    return { ok: true, status: 201 };
  });
  const response = await worker.fetch(adminRequest({ body: { subscriptionId: 2 }, token: "expected-token" }), { ADMIN_TOKEN: "expected-token" });
  assert.equal(response.status, 200);
  assert.deepEqual(sent.map((item) => item.id), [2]);
  assert.deepEqual(sent[0].payload, {
    title: "聖書通読 テスト通知",
    body: "通知設定が完了しました。",
    url: "./",
  });
  assert.equal(repository.deliveries.size, 0);
  const result = await response.json();
  assert.deepEqual(result, { ok: true, attempted: 1, delivered: 1, failed: 0 });
  assert.doesNotMatch(JSON.stringify(result), /endpoint|p256dh|auth|expected-token/);
});

test("inactive購読を拒否し、一斉送信にならない", async () => {
  const repository = createMemoryRepository();
  repository.subscriptions.set("inactive", { id: 1, endpoint: "inactive", active: false });
  let sends = 0;
  const worker = createTestWorker(repository, async () => { sends += 1; return { ok: true, status: 201 }; });
  const response = await worker.fetch(adminRequest({ token: "expected-token" }), { ADMIN_TOKEN: "expected-token" });
  assert.equal(response.status, 404);
  assert.equal(sends, 0);
});

test("管理テスト通知を10分に1回へレート制限する", async () => {
  const repository = createMemoryRepository({ rateLimitResults: [false] });
  repository.subscriptions.set("active", { id: 1, endpoint: "active", active: true });
  const worker = createTestWorker(repository);
  const response = await worker.fetch(adminRequest({ token: "expected-token" }), { ADMIN_TOKEN: "expected-token" });
  assert.equal(response.status, 429);
  assert.equal(repository.rateLimitCalls.length, 1);
  assert.equal(repository.rateLimitCalls[0][2], 1);
  assert.equal(repository.rateLimitCalls[0][3], 600);
});

test("テスト通知の404/410は対象購読だけを無効化する", async () => {
  const repository = createMemoryRepository();
  repository.subscriptions.set("active", { id: 1, endpoint: "active", active: true });
  const worker = createTestWorker(repository, async () => ({ ok: false, status: 410 }));
  const response = await worker.fetch(adminRequest({ token: "expected-token" }), { ADMIN_TOKEN: "expected-token" });
  assert.equal(response.status, 502);
  assert.equal(repository.subscriptions.get("active").active, false);
  assert.deepEqual(await response.json(), { ok: false, attempted: 1, delivered: 0, failed: 1 });
});
