import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  BOOK_CODE_TO_PRS,
  createReadingLinks,
  daysInYear,
  expandPlanForYear,
  isLeapYear,
  readingForDate,
  splitUrlCell,
  validateCalendarRows,
} from "../scripts/readings-lib.mjs";

const basePlan = [
  makeBaseItem(2, 28, "民数記11-13", ["https://www.bible.com/bible/83/NUM.11.JCB"]),
  makeBaseItem(3, 1, "民数記14-15 詩篇90", [
    "https://www.bible.com/bible/83/NUM.14.JCB",
    "https://www.bible.com/bible/83/PSA.90.JCB",
  ]),
];

test("閏年判定は2028、2100、2400年を正しく扱う", () => {
  assert.equal(isLeapYear(2028), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2400), true);
  assert.equal(daysInYear(2028), 366);
  assert.equal(daysInYear(2100), 365);
  assert.equal(daysInYear(2400), 366);
});

test("非閏年の2月28日は民数記11-13で、2月29日は存在しない", () => {
  assert.equal(readingForDate(basePlan, 2100, 2, 28).passage, "民数記11-13");
  assert.equal(readingForDate(basePlan, 2100, 2, 29), null);
});

test("閏年の2月28日と2月29日を分割し、両形式のリンクを持つ", () => {
  const feb28 = readingForDate(basePlan, 2028, 2, 28);
  const feb29 = readingForDate(basePlan, 2400, 2, 29);
  assert.equal(feb28.passage, "民数記11-12");
  assert.deepEqual(feb28.links, [{
    bibleUrl: "https://www.bible.com/bible/83/NUM.11.JCB",
    prsUrl: "https://prs.app/ja/bible/num.11.jdb",
  }]);
  assert.equal(feb29.passage, "民数記13");
  assert.deepEqual(feb29.links, [{
    bibleUrl: "https://www.bible.com/bible/83/NUM.13.JCB",
    prsUrl: "https://prs.app/ja/bible/num.13.jdb",
  }]);
});

test("3月1日は閏年でも通常計画へ戻る", () => {
  assert.equal(readingForDate(basePlan, 2028, 3, 1).passage, "民数記14-15 詩篇90");
  assert.equal(readingForDate(basePlan, 2100, 3, 1).passage, "民数記14-15 詩篇90");
});

test("URLセルを改行で分割し、文章混入を警告する", () => {
  const result = splitUrlCell("本日は受難日です。\nhttps://www.bible.com/bible/83/MAT.1.JCB\n https://www.bible.com/bible/83/MRK.1.JCB ");
  assert.deepEqual(result.urls, [
    "https://www.bible.com/bible/83/MAT.1.JCB",
    "https://www.bible.com/bible/83/MRK.1.JCB",
  ]);
  assert.deepEqual(result.issues, [{ severity: "warning", code: "url_text_mixed", value: "本日は受難日です。" }]);
});

test("PRSは節番号を除き章単位で生成し、Bible.com URLを保持する", () => {
  const result = createReadingLinks(["https://www.bible.com/bible/83/LUK.2.39.JCB"]);
  assert.deepEqual(result, {
    links: [{
      bibleUrl: "https://www.bible.com/bible/83/LUK.2.39.JCB",
      prsUrl: "https://prs.app/ja/bible/luk.2.jdb",
    }],
    issues: [],
  });
});

test("未対応書巻コードは推測せず警告する", () => {
  const result = createReadingLinks(["https://www.bible.com/bible/83/XYZ.1.JCB"]);
  assert.deepEqual(result.links, []);
  assert.deepEqual(result.issues, [{ severity: "warning", code: "unsupported_book_code", value: "XYZ" }]);
});

test("PRS書巻対応表は旧約39巻・新約27巻の合計66巻を明示する", () => {
  assert.equal(Object.keys(BOOK_CODE_TO_PRS).length, 66);
});

test("完全な年間計画は指定年の日数に展開できる", () => {
  const fullBase = [];
  const cursor = new Date(Date.UTC(2026, 0, 1));
  while (cursor.getUTCFullYear() === 2026) {
    fullBase.push(makeBaseItem(
      cursor.getUTCMonth() + 1,
      cursor.getUTCDate(),
      cursor.getUTCMonth() === 1 && cursor.getUTCDate() === 28 ? "民数記11-13" : "テスト",
      ["https://www.bible.com/bible/83/GEN.1.JCB"],
    ));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  assert.equal(expandPlanForYear(fullBase, 2028).length, 366);
  assert.equal(expandPlanForYear(fullBase, 2100).length, 365);
  assert.equal(expandPlanForYear(fullBase, 2400).length, 366);
});

test("日付重複・日付欠落・空の聖書箇所を検出する", () => {
  const rows = [
    { rowNumber: 2, date: "2026-01-01", year: 2026, passage: "", weekday: "木", calculatedWeekday: "木", urlIssues: [], linkIssues: [] },
    { rowNumber: 3, date: "2026-01-01", year: 2026, passage: "創世記1-3", weekday: "木", calculatedWeekday: "木", urlIssues: [], linkIssues: [] },
  ];
  const codes = validateCalendarRows(rows, 2026).map((issue) => issue.code);
  assert.ok(codes.includes("duplicate_date"));
  assert.ok(codes.includes("missing_date"));
  assert.ok(codes.includes("empty_passage"));
});

test("補正台帳は11操作で元警告13件を処理する", () => {
  const document = JSON.parse(fs.readFileSync(new URL("../data/readings-corrections.json", import.meta.url), "utf8"));
  assert.equal(document.corrections.length, 11);
  assert.equal(document.corrections.reduce((count, item) => count + item.resolvesWarnings.length, 0), 13);
  assert.ok(document.corrections.every((item) => item.date && item.before !== undefined && item.after !== undefined && item.reason));
});

test("実生成JSONは365日分で、全Bible.com URLにPRSリンクがある", () => {
  const plan = readJson("../data/readings-plan.json");
  const announcements = readJson("../data/announcements-2026.json");
  assert.equal(plan.plan.length, 365);
  assert.equal(new Set(plan.plan.map((item) => `${item.month}-${item.day}`)).size, 365);
  assert.equal(plan.plan[0].month, 1);
  assert.equal(plan.plan[0].day, 1);
  assert.equal(plan.plan.at(-1).month, 12);
  assert.equal(plan.plan.at(-1).day, 31);
  assert.equal(plan.plan.find((item) => item.month === 2 && item.day === 28).passage, "民数記11-13");
  assert.equal(plan.plan.find((item) => item.month === 3 && item.day === 1).passage, "民数記14-15 詩篇90");
  assert.ok(plan.plan.every((item) => item.urls.length > 0 && item.urls.length === item.links.length));
  assert.ok(plan.plan.every((item) => item.links.every((link, index) => link.bibleUrl === item.urls[index] && link.prsUrl.startsWith("https://prs.app/ja/bible/"))));
  assert.ok(plan.plan.every((item) => !("comment" in item)));
  assert.equal(announcements.year, 2026);
  assert.equal(announcements.announcements.length, 29);
  assert.ok(announcements.announcements.every((item) => item.date.startsWith("2026-")));
});

test("確定補正が生成JSONへ反映され、文章とJCBBが残らない", () => {
  const plan = readJson("../data/readings-plan.json").plan;
  const announcements = readJson("../data/announcements-2026.json").announcements;
  const allUrls = plan.flatMap((item) => item.urls);
  assert.ok(!allUrls.some((url) => url.includes("JCBB")));
  assert.ok(!allUrls.some((url) => ["本日は受難日です。", "URL", "復活祭を祝福します！", "ローシュ・ハッシャーナー", "カウントダウン祈祷会"].some((text) => url.includes(text))));
  assert.ok(reading(plan, 4, 14).urls.includes("https://bible.com/bible/83/1sa.21.JCB"));
  assert.ok(reading(plan, 8, 28).urls.includes("https://www.bible.com/bible/83/EZK.5.JCB"));
  assert.ok(reading(plan, 9, 22).urls.includes("https://www.bible.com/bible/83/ZEC.8.JCB"));
  assert.ok(reading(plan, 10, 3).urls.includes("https://www.bible.com/bible/83/LUK.2.39.JCB"));
  assert.ok(reading(plan, 11, 21).urls.includes("https://www.bible.com/bible/83/ACT.13.JCB"));
  assert.equal(announcements.find((item) => item.date === "2026-09-12").text, "ローシュ・ハッシャーナー　ユダヤ歴5787年");
  assert.equal(announcements.find((item) => item.date === "2026-12-31").text, "今夜は、カウントダウン祈祷会です");
  assert.equal(announcements.some((item) => item.date === "2026-04-18"), false);
  assert.equal(announcements.some((item) => item.date === "2026-04-20"), false);
});

function makeBaseItem(month, day, passage, urls) {
  return { month, day, passage, urls, links: createReadingLinks(urls).links };
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(new URL(relativePath, import.meta.url), "utf8"));
}

function reading(plan, month, day) {
  return plan.find((item) => item.month === month && item.day === day);
}
