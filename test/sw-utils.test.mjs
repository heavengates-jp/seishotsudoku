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

test("Cloudflare隔離設定は本番Worker書込を無効化する", async () => {
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(html, /location\.hostname\.endsWith\("\.pages\.dev"\)/);
  assert.match(html, /ENABLE_REMOTE_API: !isolatedPreview/);
  assert.match(html, /PUSH_WORKER_ORIGIN: isolatedPreview \? ""/);
  assert.match(html, /VAPID_PUBLIC_KEY: isolatedPreview \? ""/);
  assert.match(app, /if \(ENABLE_REMOTE_API\) void loadWorkerInBackground\(\)/);
  assert.match(app, /if \(!ENABLE_REMOTE_API\) return/);
});
