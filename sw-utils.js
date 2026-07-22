export function resolveNotificationUrl(value, scope) {
  const fallback = new URL(scope);
  if (!value) return fallback.href;

  try {
    const target = new URL(value, fallback);
    const isSameOrigin = target.origin === fallback.origin;
    const isInScope = target.pathname.startsWith(fallback.pathname);
    return isSameOrigin && isInScope ? target.href : fallback.href;
  } catch {
    return fallback.href;
  }
}

export async function cacheAssetsIndividually(cache, assets, logger = console) {
  const results = await Promise.allSettled(
    assets.map(async (asset) => {
      await cache.add(asset);
      return asset;
    }),
  );

  const succeeded = [];
  const failed = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      succeeded.push(assets[index]);
      return;
    }
    failed.push(assets[index]);
    logger.warn(`precache failed: ${assets[index]}`, result.reason);
  });
  return { succeeded, failed };
}
