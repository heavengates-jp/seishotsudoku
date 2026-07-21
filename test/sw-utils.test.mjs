import assert from "node:assert/strict";
import test from "node:test";
import { cacheAssetsIndividually, resolveNotificationUrl } from "../sw-utils.js";

test("通知fallbackはGitHub PagesのService Worker scopeを失わない", () => {
  const scope = "https://heavengates-jp.github.io/seishotsudoku/";
  assert.equal(resolveNotificationUrl(undefined, scope), scope);
});

test("Cloudflare Pagesのドメインルートscopeでも動作する", () => {
  const scope = "https://seishotsudoku-next.pages.dev/";
  assert.equal(resolveNotificationUrl(undefined, scope), scope);
});

test("相対通知URLはscope基準で解決する", () => {
  const scope = "https://heavengates-jp.github.io/seishotsudoku/";
  assert.equal(resolveNotificationUrl("history/?date=2026-01-01", scope), `${scope}history/?date=2026-01-01`);
});

test("外部URLとscope外URLはfallbackへ制限する", () => {
  const scope = "https://heavengates-jp.github.io/seishotsudoku/";
  assert.equal(resolveNotificationUrl("https://example.com/", scope), scope);
  assert.equal(resolveNotificationUrl("/other-app/", scope), scope);
});

test("precacheの一部失敗でも処理を完了し、成功分を保持する", async () => {
  const added = [];
  const warnings = [];
  const cache = {
    async add(asset) {
      if (asset === "./missing.json") throw new Error("not found");
      added.push(asset);
    },
  };
  const result = await cacheAssetsIndividually(
    cache,
    ["./index.html", "./missing.json", "./data/readings-plan.json"],
    { warn: (...args) => warnings.push(args) },
  );
  assert.deepEqual(added, ["./index.html", "./data/readings-plan.json"]);
  assert.deepEqual(result.succeeded, ["./index.html", "./data/readings-plan.json"]);
  assert.deepEqual(result.failed, ["./missing.json"]);
  assert.equal(warnings.length, 1);
});

test("Pages専用Push設定は対象ホストだけで有効になる", async () => {
  const { readFile } = await import("node:fs/promises");
  const { runInNewContext } = await import("node:vm");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const publicConfigSource = await readFile(new URL("../public-config.js", import.meta.url), "utf8");
  const configSource = html.match(/<script>\s*(const isCloudflarePages[\s\S]*?)<\/script>/)?.[1];
  assert.ok(configSource);

  const publicContext = { window: {} };
  runInNewContext(publicConfigSource, publicContext);
  const configFor = (hostname) => {
    const context = { location: { hostname }, window: { __PUSH_PUBLIC_CONFIG__: publicContext.window.__PUSH_PUBLIC_CONFIG__ } };
    runInNewContext(configSource, context);
    return context.window.__CONFIG__;
  };

  const pages = configFor("seishotsudoku-next.pages.dev");
  assert.equal(pages.ENABLE_PUSH, true);
  assert.equal(pages.PUSH_WORKER_ORIGIN, "https://seishotsudoku-next-api.yoshisan-teru.workers.dev");
  assert.equal(pages.ENABLE_REMOTE_API, false);
  for (const hostname of ["heavengates-jp.github.io", "localhost", "127.0.0.1", "preview.pages.dev"]) {
    const isolated = configFor(hostname);
    assert.equal(isolated.ENABLE_PUSH, false);
    assert.equal(isolated.PUSH_WORKER_ORIGIN, "");
    assert.equal(isolated.VAPID_PUBLIC_KEY, "");
  }
  assert.doesNotMatch(`${html}\n${publicConfigSource}`, /seishotsudoku-push\.teruntyo\.workers\.dev/);
  assert.match(app, /if \(ENABLE_REMOTE_API\) void loadWorkerInBackground\(\)/);
  assert.match(app, /if \(!ENABLE_REMOTE_API\) return/);
});

test("v29で新ブランド画像をキャッシュバストし、activationで旧キャッシュを削除する", async () => {
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const worker = await readFile(new URL("../sw.js", import.meta.url), "utf8");
  assert.match(html, /\.\/public-config\.js\?v=26/);
  assert.match(html, /\.\/app\.js\?v=26/);
  assert.match(worker, /seishotsudoku-pwa-v29-brand-cache-bust/);
  assert.match(worker, /\.\/install\.html/);
  assert.match(worker, /\.\/public-config\.js\?v=26/);
  assert.match(worker, /\.\/app-core\.js\?v=26/);
  assert.match(worker, /\.\/icons\/favicon-32\.png/);
  assert.match(worker, /\.\/icons\/icon-96\.png\?v=28/);
  assert.match(worker, /\.\/icons\/icon-192\.png\?v=28/);
  assert.match(worker, /keys\.filter\(\(key\) => key !== CACHE_NAME\)/);
  assert.doesNotMatch(worker, /seishotsudoku-pwa-v25-next-push-ui/);
});
