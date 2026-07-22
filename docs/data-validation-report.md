# 元データ検証レポート

## 実行結果

- 正本: `自動送信2026：HG聖書通読 WebAPI 20260706.xlsx`（Git管理対象外）
- 対象シート: `聖書箇所`
- 対象年: 2026
- 年間読書計画: 365件
- 2026年固有コメント: 29件
- 適用した補正: 11件
- 処理済みの元警告: 13件
- PRSリンク: 515件
- 残存警告: 0件
- エラー: 0件

補正は元Excelを書き換えず、`data/readings-corrections.json` をExcel読込後・検証前に適用した。

## 適用した補正

| 日付 | ID | 修正前 | 修正後 | 理由 | 解決した警告 |
| --- | --- | --- | --- | --- | ---: |
| 2026-02-28 | `2026-02-28-leap-year-rule` | {"passage":"民数記11-13","url":"https://www.bible.com/bible/83/NUM.11.JCB"} | {"nonLeapYear":"2/28 民数記11-13","leapYear":"2/28 民数記11-12、2/29 民数記13"} | 元Excelは非閏年の正本として保持し、閏年だけアプリ側で分割する。 | 1 |
| 2026-04-14 | `2026-04-14-reading-url` | https://bible.com/bible/83/1sa.24.JCB | https://bible.com/bible/83/1sa.21.JCB | 聖書箇所「Ⅰサムエル21-24」の開始章に合わせる。 | 1 |
| 2026-04-18 | `2026-04-18-remove-good-friday-text` | 本日は受難日です。 |  | 2026年の受難日は4月3日のため、4月18日のURL列とコメントから除外する。 | 1 |
| 2026-04-18 | `2026-04-18-remove-url-label` | URL |  | URL列に混入した見出し文字列であり、配信データには不要。 | 1 |
| 2026-04-20 | `2026-04-20-remove-easter-text` | 復活祭を祝福します！ |  | 2026年の復活祭は4月5日のため、4月20日のURL列とコメントから除外する。 | 1 |
| 2026-08-28 | `2026-08-28-url-suffix` | https://www.bible.com/bible/83/EZK.5.JCBB | https://www.bible.com/bible/83/EZK.5.JCB | Bible.com URL末尾の余分なBを除去する。 | 2 |
| 2026-09-12 | `2026-09-12-move-announcement` | ローシュ・ハッシャーナー　ユダヤ歴5787年 | ローシュ・ハッシャーナー　ユダヤ歴5787年 | URLではなく2026年固有の行事案内として保存する。 | 1 |
| 2026-09-22 | `2026-09-22-url-suffix` | https://www.bible.com/bible/83/ZEC.8.JCBB | https://www.bible.com/bible/83/ZEC.8.JCB | Bible.com URL末尾の余分なBを除去する。 | 2 |
| 2026-10-03 | `2026-10-03-reading-url` | https://www.bible.com/bible/83/LUK.2.59.JCB | https://www.bible.com/bible/83/LUK.2.39.JCB | 聖書箇所「ルカ2：39-52」の開始節に合わせる。 | 1 |
| 2026-11-21 | `2026-11-21-reading-url` | https://www.bible.com/bible/83/ACT.11.JCB | https://www.bible.com/bible/83/ACT.13.JCB | 聖書箇所「使徒13-14」の開始章に合わせる。 | 1 |
| 2026-12-31 | `2026-12-31-move-announcement` | 今夜は、カウントダウン祈祷会です | 今夜は、カウントダウン祈祷会です | URLではなく2026年固有の行事案内として保存する。 | 1 |

## 残存する検出事項

| 重大度 | 日付 | Excel行 | コード | 内容 |
| --- | --- | ---: | --- | --- |
| - | - | - | - | なし |

## 検証内容

- 補正台帳の修正前データが元Excelと一致し、各補正が1回だけ適用されること
- 2026年の日付重複・欠落、空の聖書箇所、曜日差異
- URL列への文章混入、不正URL、Bible.com URL形式
- 明示的な書巻コード対応表によるPRS章単位リンク生成
- すべてのBible.com URLにPRSリンクが併記されること
- 2026年固有コメントが読書計画と別JSONに保存されること
- 閏年展開は自動テストで2028年、2100年、2400年を検証
