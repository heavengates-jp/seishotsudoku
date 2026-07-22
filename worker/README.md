# seishotsudoku-next-api（ローカル設計）

再構築版専用のCloudflare Worker / D1 / Web Push基盤です。既存の本番Worker、D1、VAPID鍵とは共有しません。

## 予定するCloudflareリソース

- Worker: `seishotsudoku-next-api`
- D1: `seishotsudoku-next-db`
- Pages許可Origin: `https://seishotsudoku-next.pages.dev`
- D1 binding: `DB`
- Secrets: `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `ADMIN_TOKEN`（Gitへ保存しない）
- Variables: `VAPID_PUBLIC_KEY`, `PAGES_ORIGIN`

## デプロイ前に必要な設定

この文書のコマンドは設計手順であり、現段階では実行しません。

1. 新規D1を作成し、`wrangler.toml`の`database_id`を新しいIDへ置換する。
2. 新しいVAPID鍵ペアを安全な端末上で生成する。既存鍵は流用しない。
3. 公開鍵だけを`wrangler.toml`とCloudflare Pages版の`VAPID_PUBLIC_KEY`へ設定する。
4. 秘密鍵は標準出力、ログ、ファイルへ残さず、`wrangler secret put VAPID_PRIVATE_KEY`でWorker Secretへ登録する。
5. `VAPID_SUBJECT`は個人情報を公開リポジトリへ残さず、Worker Secretへ登録する。
6. migrationを新規D1へ適用する。
7. Worker URL確定後、Cloudflare Pages版の`PUSH_WORKER_ORIGIN`へ設定する。
8. `npm test`と`npm run worker:check`を再実行してからデプロイする。

## Cron

Cloudflare Cron TriggerはUTCです。

- 毎日 6:30 JST: `30 21 * * *`
- 月〜土 12:00 JST: `0 3 * * MON-SAT`
- 日曜 13:00 JST: `0 4 * * SUN`

曜日はCloudflareの数値曜日解釈の取り違えを避けるため名前で指定しています。Worker内でも`Asia/Tokyo`で配信枠を再検証し、D1の一意制約で同じ日・同じ枠の二重配信を防ぎます。

## ローカル検証

```powershell
npm test
npm run worker:check
```

`worker:check`はdry-runのみで、Cloudflareへデプロイしません。
