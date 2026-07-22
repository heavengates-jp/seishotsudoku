const RATE_LIMIT_WINDOW_SECONDS = 600;
const RATE_LIMIT_MAX_REQUESTS = 10;

export function createD1Repository(db) {
  return {
    async checkRateLimit(clientKey, nowMs = Date.now(), maxRequests = RATE_LIMIT_MAX_REQUESTS, windowSeconds = RATE_LIMIT_WINDOW_SECONDS) {
      const windowStart = Math.floor(nowMs / 1000 / windowSeconds) * windowSeconds;
      await db.prepare(`
        INSERT INTO api_rate_limits (client_key, window_start, request_count)
        VALUES (?, ?, 1)
        ON CONFLICT(client_key, window_start)
        DO UPDATE SET request_count = request_count + 1
      `).bind(clientKey, windowStart).run();
      const row = await db.prepare(`
        SELECT request_count FROM api_rate_limits WHERE client_key = ? AND window_start = ?
      `).bind(clientKey, windowStart).first();
      return Number(row?.request_count ?? 0) <= maxRequests;
    },

    async subscribe(subscription) {
      await db.prepare(`
        INSERT INTO push_subscriptions (endpoint, p256dh, auth, name, user_agent, active)
        VALUES (?, ?, ?, ?, ?, 1)
        ON CONFLICT(endpoint) DO UPDATE SET
          p256dh = excluded.p256dh,
          auth = excluded.auth,
          name = excluded.name,
          user_agent = excluded.user_agent,
          active = 1,
          updated_at = CURRENT_TIMESTAMP
      `).bind(
        subscription.endpoint,
        subscription.keys.p256dh,
        subscription.keys.auth,
        subscription.name,
        subscription.userAgent,
      ).run();
    },

    async unsubscribe(endpoint) {
      const result = await db.prepare(`
        UPDATE push_subscriptions SET active = 0, updated_at = CURRENT_TIMESTAMP WHERE endpoint = ?
      `).bind(endpoint).run();
      return Number(result.meta?.changes ?? 0) > 0;
    },

    async listActiveSubscriptions() {
      const result = await db.prepare(`
        SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE active = 1 ORDER BY id
      `).all();
      return result.results ?? [];
    },

    async getActiveSubscriptionById(id) {
      return db.prepare(`
        SELECT id, endpoint, p256dh, auth
        FROM push_subscriptions
        WHERE id = ? AND active = 1
      `).bind(id).first();
    },

    async deactivate(id) {
      await db.prepare(`
        UPDATE push_subscriptions SET active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).bind(id).run();
    },

    async claimDelivery(date, scheduleKey) {
      const result = await db.prepare(`
        INSERT OR IGNORE INTO push_delivery_history (delivery_date, schedule_key, status)
        VALUES (?, ?, 'processing')
      `).bind(date, scheduleKey).run();
      return Number(result.meta?.changes ?? 0) === 1;
    },

    async completeDelivery(date, scheduleKey, counts, status = "sent") {
      await db.prepare(`
        UPDATE push_delivery_history
        SET status = ?, attempted_count = ?, delivered_count = ?, failed_count = ?, completed_at = CURRENT_TIMESTAMP
        WHERE delivery_date = ? AND schedule_key = ?
      `).bind(status, counts.attempted, counts.delivered, counts.failed, date, scheduleKey).run();
    },
  };
}
