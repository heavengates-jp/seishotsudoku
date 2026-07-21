import { buildNotification, getScheduleSlot } from "./schedule.js";
import { createD1Repository } from "./repository.js";
import { sendWebPush } from "./push.js";

const DEFAULT_PAGES_ORIGIN = "https://seishotsudoku-next.pages.dev";
const LOCAL_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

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

function json(body, status, origin = null) {
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  if (origin) Object.assign(headers, corsHeaders(origin));
  return new Response(JSON.stringify(body), { status, headers });
}
