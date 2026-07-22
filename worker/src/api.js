import { buildNotification, getScheduleSlot } from "./schedule.js";
import { createD1Repository } from "./repository.js";
import { sendWebPush } from "./push.js";

const DEFAULT_PAGES_ORIGIN = "https://seishotsudoku-next.pages.dev";
const LOCAL_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const ADMIN_RATE_LIMIT_WINDOW_SECONDS = 600;
const ADMIN_RATE_LIMIT_MAX_REQUESTS = 1;
const TEST_NOTIFICATION = Object.freeze({
  title: "\u8056\u66f8\u901a\u8aad \u30c6\u30b9\u30c8\u901a\u77e5",
  body: "\u901a\u77e5\u8a2d\u5b9a\u304c\u5b8c\u4e86\u3057\u307e\u3057\u305f\u3002",
  url: "./",
});

export function createWorker({ plan, announcements, repositoryFactory = createD1Repository, pushSender = sendWebPush }) {
  return {
    async fetch(request, env) {
      const origin = request.headers.get("Origin");
      const allowedOrigin = getAllowedOrigin(origin, env.PAGES_ORIGIN);
      if (request.method === "OPTIONS") {
        return allowedOrigin ? new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) }) : json({ error: "Origin not allowed" }, 403);
      }

      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === "/health") {
        return json({ ok: true, service: "seishotsudoku-next-api" }, 200, allowedOrigin);
      }
      if (url.pathname === "/admin/test-push") {
        if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
        if (!env.ADMIN_TOKEN) return json({ error: "Not found" }, 404);
        if (!(await hasValidBearerToken(request, env.ADMIN_TOKEN))) {
          return json({ error: "Unauthorized" }, 401, null, { "WWW-Authenticate": "Bearer" });
        }

        const repository = repositoryFactory(env.DB);
        const clientKey = `admin:test-push:${request.headers.get("CF-Connecting-IP") || "unknown"}`;
        if (!(await repository.checkRateLimit(clientKey, Date.now(), ADMIN_RATE_LIMIT_MAX_REQUESTS, ADMIN_RATE_LIMIT_WINDOW_SECONDS))) {
          return json({ error: "Too many requests" }, 429);
        }

        const body = await safeJson(request);
        const subscriptionId = Number(body?.subscriptionId);
        if (!Number.isSafeInteger(subscriptionId) || subscriptionId <= 0) {
          return json({ error: "Invalid subscription" }, 400);
        }
        const subscription = await repository.getActiveSubscriptionById(subscriptionId);
        if (!subscription) return json({ error: "Active subscription not found" }, 404);

        const counts = { attempted: 1, delivered: 0, failed: 0 };
        try {
          const result = await pushSender(subscription, TEST_NOTIFICATION, env);
          if (result.ok) counts.delivered = 1;
          else {
            counts.failed = 1;
            if (result.status === 404 || result.status === 410) await repository.deactivate(subscription.id);
          }
        } catch {
          counts.failed = 1;
        }
        return json({ ok: counts.delivered === 1, ...counts }, counts.delivered === 1 ? 200 : 502);
      }
      if (!allowedOrigin) return json({ error: "Origin not allowed" }, 403);

      const repository = repositoryFactory(env.DB);
      if (request.method === "POST" && (url.pathname === "/subscribe" || url.pathname === "/unsubscribe")) {
        const clientKey = request.headers.get("CF-Connecting-IP") || "unknown";
        if (!(await repository.checkRateLimit(clientKey))) return json({ error: "Too many requests" }, 429, allowedOrigin);
      }

      if (request.method === "POST" && url.pathname === "/subscribe") {
        const body = await safeJson(request);
        const subscription = validateSubscription(body, request.headers.get("User-Agent"));
        if (!subscription) return json({ error: "Invalid subscription" }, 400, allowedOrigin);
        await repository.subscribe(subscription);
        return json({ ok: true }, 201, allowedOrigin);
      }

      if (request.method === "POST" && url.pathname === "/unsubscribe") {
        const body = await safeJson(request);
        const endpoint = validateEndpoint(body?.endpoint);
        if (!endpoint) return json({ error: "Invalid endpoint" }, 400, allowedOrigin);
        await repository.unsubscribe(endpoint);
        return json({ ok: true }, 200, allowedOrigin);
      }

      return json({ error: "Not found" }, 404, allowedOrigin);
    },

    async scheduled(controller, env) {
      const now = new Date(controller.scheduledTime);
      const scheduleKey = getScheduleSlot(now);
      if (!scheduleKey) return;
      const repository = repositoryFactory(env.DB);
      const notification = buildNotification(plan, announcements, now);
      if (!(await repository.claimDelivery(notification.date.ymd, scheduleKey))) return;

      const subscriptions = await repository.listActiveSubscriptions();
      const counts = { attempted: subscriptions.length, delivered: 0, failed: 0 };
      for (const subscription of subscriptions) {
        try {
          const result = await pushSender(subscription, notification.payload, env);
          if (result.ok) counts.delivered += 1;
          else {
            counts.failed += 1;
            if (result.status === 404 || result.status === 410) await repository.deactivate(subscription.id);
          }
        } catch {
          counts.failed += 1;
        }
      }
      await repository.completeDelivery(notification.date.ymd, scheduleKey, counts, "sent");
    },
  };
}

export function getAllowedOrigin(origin, pagesOrigin = DEFAULT_PAGES_ORIGIN) {
  if (!origin) return null;
  const normalizedPagesOrigin = String(pagesOrigin || DEFAULT_PAGES_ORIGIN).replace(/\/$/, "");
  return origin === normalizedPagesOrigin || LOCAL_ORIGIN.test(origin) ? origin : null;
}

export function validateSubscription(body, userAgent = "") {
  const endpoint = validateEndpoint(body?.endpoint);
  const p256dh = String(body?.keys?.p256dh ?? "");
  const auth = String(body?.keys?.auth ?? "");
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 80) || null : null;
  if (!endpoint || p256dh.length < 40 || p256dh.length > 200 || auth.length < 8 || auth.length > 100) return null;
  if (!BASE64URL.test(p256dh) || !BASE64URL.test(auth)) return null;
  return { endpoint, keys: { p256dh, auth }, name, userAgent: String(userAgent ?? "").slice(0, 255) || null };
}

function validateEndpoint(value) {
  try {
    const url = new URL(String(value ?? ""));
    return url.protocol === "https:" && url.href.length <= 2048 ? url.href : null;
  } catch {
    return null;
  }
}

async function safeJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

async function hasValidBearerToken(request, expectedToken) {
  const authorization = request.headers.get("Authorization") || "";
  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  if (!match) return false;
  const encoder = new TextEncoder();
  const [actualHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(match[1])),
    crypto.subtle.digest("SHA-256", encoder.encode(String(expectedToken))),
  ]);
  const actual = new Uint8Array(actualHash);
  const expected = new Uint8Array(expectedHash);
  let difference = actual.length ^ expected.length;
  for (let index = 0; index < Math.max(actual.length, expected.length); index += 1) {
    difference |= (actual[index] ?? 0) ^ (expected[index] ?? 0);
  }
  return difference === 0;
}

function json(body, status, origin = null, additionalHeaders = {}) {
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  if (origin) Object.assign(headers, corsHeaders(origin));
  Object.assign(headers, additionalHeaders);
  return new Response(JSON.stringify(body), { status, headers });
}
