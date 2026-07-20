# seishotsudoku

Heaven Gates 聖書通読アプリの既存フロントと、年間読書データ生成ツールを格納しています。

現在の再開発段階では、指定Excelをビルド時に検証済みJSONへ変換します。ブラウザ実行時にExcelを読み込む構成ではありません。既存アプリへのJSON組込みは次工程で行います。

## 必要環境

- Node.js 20以降
- npm

## セットアップ

```powershell
npm install
```

元Excelを次へ配置します。

```text
source-data/自動送信2026：HG聖書通読 WebAPI 20260706.xlsx
```

`source-data/*.xlsx` は `.gitignore` 対象です。内容確認が完了するまでGitへ追加しないでください。

## Excel取込とJSON生成

```powershell
npm run import:readings
```

`source-data` にExcelが1ファイルだけある場合は自動検出します。明示する場合は次のように指定できます。

```powershell
node scripts/import-readings.mjs "source-data/自動送信2026：HG聖書通読 WebAPI 20260706.xlsx"
```

入力仕様:

- シート: `聖書箇所`
- A列: 日付
- B列: 曜日
- C列: 聖書箇所
- D列: URL（改行区切りで複数指定可能）
- E列: 2026年固有のHG向けコメント

生成物:

- `data/readings-plan.json`: 月日ベースの年間読書計画
- `data/announcements-2026.json`: 2026年固有コメント
- `data/readings-corrections.json`: Git管理外の元Excelへ適用する再現可能な補正台帳
- `docs/data-validation-report.md`: 警告・エラー一覧

取込処理はExcelを変更せず、`readings-corrections.json` の補正を読込後・検証前に適用します。各補正では日付、修正前、修正後、理由、解決する警告を記録します。修正前データがExcelと一致しない場合や、補正対象が複数ある場合は処理を失敗させます。

URL列に混入した文章、不正URL、日付重複、日付欠落、空の聖書箇所を検出します。補正台帳にない疑わしい値は自動修正しません。エラーがある場合も確認用のJSONとレポートを出力しますが、コマンド終了コードは失敗になります。

### 読書リンク形式

`readings-plan.json` は、従来のBible.com URLを `urls` に保持し、同じ順序で `links` にBible.comとPRSのペアを保存します。

```json
{
  "month": 1,
  "day": 1,
  "passage": "創世記1-3",
  "urls": ["https://www.bible.com/bible/83/GEN.1.JCB"],
  "links": [
    {
      "bibleUrl": "https://www.bible.com/bible/83/GEN.1.JCB",
      "prsUrl": "https://prs.app/ja/bible/gen.1.jdb"
    }
  ]
}
```

PRSは明示的な66書巻対応表から章単位で生成します。Bible.com URLに節番号がある場合もPRSでは節番号を除きます。未対応書巻コードや変換できないURL形式は推測せず、検証警告として出力します。将来の画面実装では、同じリンクペアから「聖書を読む」と「聴くドラマ聖書」を別ボタンとして表示してください。

## テスト

```powershell
npm test
```

2028年、2100年、2400年の閏年規則、2月28日・2月29日の分割、3月1日の通常計画への復帰、複数URL分割、文章混入検出、補正台帳の13警告処理、PRS変換、未対応書巻警告、年間365件のリンク完全性を確認します。

## 現行アプリ

既存の静的フロントは `index.html`、`app.js`、`sw.js` です。この段階では既存アプリの読込経路、Worker、D1、Push通知を変更していません。
