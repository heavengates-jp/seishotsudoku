import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import readXlsxFile from "read-excel-file/node";
import {
  SOURCE_YEAR,
  TIMEZONE,
  createReadingLinks,
  excelSerialToUtcDate,
  isoDate,
  splitUrlCell,
  validateCalendarRows,
  weekdayJa,
} from "./readings-lib.mjs";

const SOURCE_VERSION = "20260706";
const SHEET_NAME = "聖書箇所";
const root = process.cwd();
const sourcePath = await resolveSourcePath(process.argv[2]);
const correctionsPath = path.join(root, "data", "readings-corrections.json");
const planPath = path.join(root, "data", "readings-plan.json");
const announcementsPath = path.join(root, "data", "announcements-2026.json");
const reportPath = path.join(root, "docs", "data-validation-report.md");

const correctionsDocument = JSON.parse(await fs.readFile(correctionsPath, "utf8"));
if (correctionsDocument.sourceVersion !== SOURCE_VERSION) {
  throw new Error(`補正台帳のsourceVersionが一致しません: ${correctionsDocument.sourceVersion}`);
}

const workbookData = await readXlsxFile(sourcePath, { sheets: [SHEET_NAME] });
const sheetEntry = workbookData.find((entry) => entry.sheet === SHEET_NAME);
if (!sheetEntry) throw new Error(`対象シート「${SHEET_NAME}」がありません。`);
const sheet = sheetEntry.data;
validateHeaders(sheet);

const rawRows = [];
for (let rowIndex = 1; rowIndex < sheet.length; rowIndex += 1) {
  const rowNumber = rowIndex + 1;
  const row = sheet[rowIndex];
  const date = excelSerialToUtcDate(row[0]);
  if (!date) continue;
  rawRows.push({
    rowNumber,
    date: isoDate(date),
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekday: cellText(row[1]).trim(),
    calculatedWeekday: weekdayJa(date),
    passage: cellText(row[2]).trim(),
    rawUrl: cellText(row[3]),
    comment: cellText(row[4]).trim(),
  });
}

const sourceRows = rawRows.filter((row) => row.year === SOURCE_YEAR);
const appliedCorrections = applyCorrections(sourceRows, correctionsDocument.corrections);
for (const row of sourceRows) {
  const parsedUrls = splitUrlCell(row.rawUrl);
  const parsedLinks = createReadingLinks(parsedUrls.urls);
  row.urls = parsedUrls.urls;
  row.links = parsedLinks.links;
  row.urlIssues = parsedUrls.issues;
  row.linkIssues = parsedLinks.issues;
}

const issues = validateCalendarRows(sourceRows, SOURCE_YEAR).sort(compareIssues);
const generatedAt = (await fs.stat(sourcePath)).mtime.toISOString();
const plan = sourceRows
  .sort((a, b) => a.date.localeCompare(b.date))
  .map(({ month, day, passage, urls, links }) => ({ month, day, passage, urls, links }));
const announcements = sourceRows
  .filter((row) => row.comment)
  .map(({ date, comment: text }) => ({ date, text }));

const planDocument = { timezone: TIMEZONE, sourceVersion: SOURCE_VERSION, generatedAt, plan };
const announcementsDocument = { timezone: TIMEZONE, sourceVersion: SOURCE_VERSION, year: SOURCE_YEAR, generatedAt, announcements };

await fs.mkdir(path.dirname(planPath), { recursive: true });
await fs.mkdir(path.dirname(reportPath), { recursive: true });
await fs.writeFile(planPath, `${JSON.stringify(planDocument, null, 2)}\n`, "utf8");
await fs.writeFile(announcementsPath, `${JSON.stringify(announcementsDocument, null, 2)}\n`, "utf8");
await fs.writeFile(reportPath, renderReport({ sourcePath, sourceRows, announcements, issues, appliedCorrections }), "utf8");

const warnings = issues.filter((issue) => issue.severity === "warning").length;
const errors = issues.filter((issue) => issue.severity === "error").length;
const prsLinks = plan.reduce((count, item) => count + item.links.length, 0);
const resolvedWarnings = appliedCorrections.reduce((count, item) => count + item.resolvesWarnings.length, 0);
console.log(`読書計画: ${plan.length}件`);
console.log(`2026年固有コメント: ${announcements.length}件`);
console.log(`補正適用: ${appliedCorrections.length}件（元警告${resolvedWarnings}件を処理）`);
console.log(`PRSリンク: ${prsLinks}件`);
console.log(`残存警告: ${warnings}件`);
console.log(`エラー: ${errors}件`);
console.log(`生成: ${path.relative(root, planPath)}`);
console.log(`生成: ${path.relative(root, announcementsPath)}`);
console.log(`生成: ${path.relative(root, reportPath)}`);
if (errors > 0) process.exitCode = 1;

function applyCorrections(rows, corrections) {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const applied = [];
  for (const correction of corrections) {
    const row = byDate.get(correction.date);
    if (!row) throw new Error(`補正対象日がありません: ${correction.id}`);
    switch (correction.operation) {
      case "leap-year-rule":
        if (row.passage !== correction.before.passage || !row.rawUrl.split(/\r?\n/).map((line) => line.trim()).includes(correction.before.url)) {
          throw new Error(`閏年補正の修正前データが一致しません: ${correction.id}`);
        }
        break;
      case "replace-url":
        row.rawUrl = replaceExactlyOnce(row.rawUrl, correction.before, correction.after, correction.id);
        break;
      case "remove-url-line":
        row.rawUrl = removeExactLine(row.rawUrl, correction.before, correction.id);
        break;
      case "move-url-line-to-announcement":
        row.rawUrl = removeExactLine(row.rawUrl, correction.before, correction.id);
        row.comment = appendUniqueLine(row.comment, correction.after);
        break;
      default:
        throw new Error(`未対応の補正操作です: ${correction.operation}`);
    }
    applied.push(correction);
  }
  return applied;
}

function replaceExactlyOnce(value, before, after, id) {
  const occurrences = value.split(before).length - 1;
  if (occurrences !== 1) throw new Error(`補正対象が1件ではありません: ${id} (${occurrences}件)`);
  return value.replace(before, after);
}

function removeExactLine(value, before, id) {
  const lines = value.split(/\r?\n/);
  const matchingIndexes = lines
    .map((line, index) => ({ line: line.trim(), index }))
    .filter((item) => item.line === before)
    .map((item) => item.index);
  if (matchingIndexes.length !== 1) throw new Error(`除外対象行が1件ではありません: ${id} (${matchingIndexes.length}件)`);
  return lines.filter((_, index) => index !== matchingIndexes[0]).join("\n");
}

function appendUniqueLine(existing, line) {
  const lines = String(existing ?? "").split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
  if (!lines.includes(line)) lines.push(line);
  return lines.join("\n");
}

async function resolveSourcePath(argument) {
  if (argument) return path.resolve(root, argument);
  const sourceDir = path.join(root, "source-data");
  const names = (await fs.readdir(sourceDir)).filter((name) => name.toLowerCase().endsWith(".xlsx"));
  if (names.length !== 1) throw new Error(`source-data の .xlsx は1ファイル必要です（現在${names.length}ファイル）。`);
  return path.join(sourceDir, names[0]);
}

function validateHeaders(sheet) {
  const expected = ["日付", "曜日", "聖書箇所", "URL"];
  for (let index = 0; index < expected.length; index += 1) {
    const actual = cellText(sheet[0][index]).trim();
    if (actual !== expected[index]) throw new Error(`${String.fromCharCode(65 + index)}列見出しが不正です: ${actual}`);
  }
  const commentHeader = cellText(sheet[0][4]).replace(/\s/g, "");
  if (!commentHeader.includes("コメント") || !commentHeader.includes("HG向け")) {
    throw new Error(`E列見出しが不正です: ${cellText(sheet[0][4])}`);
  }
}

function cellText(value) {
  return value == null ? "" : String(value);
}

function compareIssues(a, b) {
  return `${a.date ?? ""}:${a.row ?? 0}:${a.code}`.localeCompare(`${b.date ?? ""}:${b.row ?? 0}:${b.code}`);
}

function renderReport({ sourcePath, sourceRows, announcements, issues, appliedCorrections }) {
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const resolvedWarnings = appliedCorrections.reduce((count, item) => count + item.resolvesWarnings.length, 0);
  const prsLinks = sourceRows.reduce((count, row) => count + row.links.length, 0);
  const lines = [
    "# 元データ検証レポート",
    "",
    "## 実行結果",
    "",
    `- 正本: \`${path.basename(sourcePath)}\`（Git管理対象外）`,
    `- 対象シート: \`${SHEET_NAME}\``,
    `- 対象年: ${SOURCE_YEAR}`,
    `- 年間読書計画: ${sourceRows.length}件`,
    `- 2026年固有コメント: ${announcements.length}件`,
    `- 適用した補正: ${appliedCorrections.length}件`,
    `- 処理済みの元警告: ${resolvedWarnings}件`,
    `- PRSリンク: ${prsLinks}件`,
    `- 残存警告: ${warnings}件`,
    `- エラー: ${errors}件`,
    "",
    "補正は元Excelを書き換えず、`data/readings-corrections.json` をExcel読込後・検証前に適用した。",
    "",
    "## 適用した補正",
    "",
    "| 日付 | ID | 修正前 | 修正後 | 理由 | 解決した警告 |",
    "| --- | --- | --- | --- | --- | ---: |",
  ];
  for (const correction of appliedCorrections) {
    lines.push(`| ${correction.date} | \`${correction.id}\` | ${formatCell(correction.before)} | ${formatCell(correction.after)} | ${formatCell(correction.reason)} | ${correction.resolvesWarnings.length} |`);
  }
  lines.push("", "## 残存する検出事項", "", "| 重大度 | 日付 | Excel行 | コード | 内容 |", "| --- | --- | ---: | --- | --- |");
  if (issues.length === 0) lines.push("| - | - | - | - | なし |");
  else {
    for (const issue of issues) {
      lines.push(`| ${issue.severity === "error" ? "エラー" : "警告"} | ${issue.date ?? "-"} | ${issue.row ?? "-"} | \`${issue.code}\` | ${formatCell(issue.value ?? "")} |`);
    }
  }
  lines.push(
    "",
    "## 検証内容",
    "",
    "- 補正台帳の修正前データが元Excelと一致し、各補正が1回だけ適用されること",
    "- 2026年の日付重複・欠落、空の聖書箇所、曜日差異",
    "- URL列への文章混入、不正URL、Bible.com URL形式",
    "- 明示的な書巻コード対応表によるPRS章単位リンク生成",
    "- すべてのBible.com URLにPRSリンクが併記されること",
    "- 2026年固有コメントが読書計画と別JSONに保存されること",
    "- 閏年展開は自動テストで2028年、2100年、2400年を検証",
    "",
  );
  return lines.join("\n");
}

function formatCell(value) {
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " / ");
}
