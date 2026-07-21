import { buildPushPayload } from "@block65/webcrypto-web-push";

export async function sendWebPush(subscriptionRow, notification, env) {
  const subscription = {
    endpoint: subscriptionRow.endpoint,
    expirationTime: null,
    keys: { p256dh: subscriptionRow.p256dh, auth: subscriptionRow.auth },
  };
  const request = await buildPushPayload(
    { data: JSON.stringify(notification), options: { ttl: 3600 } },
    subscription,
    {
      subject: env.VAPID_SUBJECT,
      publicKey: env.VAPID_PUBLIC_KEY,
      privateKey: env.VAPID_PRIVATE_KEY,
    },
  );
  const response = await fetch(subscription.endpoint, request);
  return { ok: response.ok, status: response.status };
}
