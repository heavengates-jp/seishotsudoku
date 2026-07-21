import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  buildPastReadings,
  filterPastReadings,
  getAnnouncementForDate,
  getJapanDateParts,
  getReadingForDate,
  passageLabels,
  resolveDisplayDate,
} from "../app-core.js";

const plan = readJson("../data/readings-plan.json").plan;
const announcements = readJson("../data/announcements-2026.json").announcements;

test("日本時間の日付はUTC日付の境界を越えて取得する", () => {
  assert.deepEqual(getJapanDateParts(new Date("2026-07-20T15:30:00.000Z")), {
    year: 2026,
    month: 7,
    day: 21,
    ymd: "2026-07-21",
  });
});

test("dateクエリがある場合は検証済みの日付を表示対象にする", () => {
  assert.equal(resolveDisplayDate("?date=2026-01-01").ymd, "2026-01-01");
  assert.equal(resolveDisplayDate("?date=2100-02-29", new Date("2026-07-20T15:30:00Z")).ymd, "2026-07-21");
});

test("指定された2026年の日付を年間JSONから取得する", () => {
  assert.equal(getReadingForDate(plan, resolveDisplayDate("?date=2026-01-01")).passage, "創世記1-3");
  assert.equal(getReadingForDate(plan, resolveDisplayDate("?date=2026-03-01")).passage, "民数記14-15 詩篇90");
  assert.equal(getReadingForDate(plan, resolveDisplayDate("?date=2026-07-21")).passage, "ホセア8-14");
  assert.equal(getReadingForDate(plan, resolveDisplayDate("?date=2026-12-31")).passage, "黙示録19-22");
});

test("閏年と非閏年の2月末を既存ルールで展開する", () => {
  assert.equal(getReadingForDate(plan, resolveDisplayDate("?date=2028-02-28")).passage, "民数記11-12");
  assert.equal(getReadingForDate(plan, resolveDisplayDate("?date=2028-02-29")).passage, "民数記13");
  assert.equal(getReadingForDate(plan, resolveDisplayDate("?date=2100-02-28")).passage, "民数記11-13");
  assert.equal(getReadingForDate(plan, resolveDisplayDate("?date=2028-03-01")).passage, "民数記14-15 詩篇90");
});

test("2026年固有案内は2027年以降へ転用しない", () => {
  const announcement = getAnnouncementForDate(announcements, resolveDisplayDate("?date=2026-12-31"));
  assert.equal(announcement.text, "今夜は、カウントダウン祈祷会です");
  assert.equal(getAnnouncementForDate(announcements, resolveDisplayDate("?date=2027-12-31")), null);
});

test("複数箇所はリンク単位で分かる見出しを返す", () => {
  assert.deepEqual(passageLabels("民数記14-15 詩篇90", 2), ["民数記14-15", "詩篇90"]);
});

test("高速表示版は年替わり削除を持たず、新JSONをprecacheする", () => {
  const appSource = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const workerSource = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.equal(appSource.includes("resetIfNewYear"), false);
  assert.equal(appSource.includes("read:${displayDate.ymd}"), true);
  assert.equal(appSource.includes("like:${displayDate.ymd}"), true);
  assert.equal(workerSource.includes("./data/readings-plan.json"), true);
  assert.equal(workerSource.includes("./data/announcements-2026.json"), true);
  assert.equal(workerSource.includes("self.skipWaiting()"), true);
  assert.equal(appSource.includes('from "./app-core.js?v=26"'), true);
  assert.equal(workerSource.includes("cache.addAll"), false);
  assert.equal(workerSource.includes("self.registration.scope"), true);
});

test("iOSではアプリをインストールボタンを表示しない", () => {
  const appSource = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.equal(appSource.includes("elements.installButton.hidden = ios;"), true);
});

test("2026-07-21の過去一覧は1月1日から7月20日までを新しい順で返す", () => {
  const past = buildPastReadings(plan, resolveDisplayDate("?date=2026-07-21"));
  assert.equal(past.length, 201);
  assert.deepEqual(past.slice(0, 3).map(({ ymd, passage }) => ({ ymd, passage })), [
    { ymd: "2026-07-20", passage: "ホセア1-7" },
    { ymd: "2026-07-19", passage: "Ⅱ列王記18：1-8 Ⅱ歴代誌29-31 詩篇48" },
    { ymd: "2026-07-18", passage: "イザヤ23-27" },
  ]);
  assert.equal(past.at(-1).ymd, "2026-01-01");
  assert.equal(past.some((item) => item.ymd >= "2026-07-21"), false);
});

test("未読のみとすべてを切り替え、既読解除で未読一覧へ戻る", () => {
  const past = buildPastReadings(plan, resolveDisplayDate("?date=2026-01-04"));
  const readDates = new Set(["2026-01-03"]);
  const isRead = (ymd) => readDates.has(ymd);
  assert.deepEqual(filterPastReadings(past, "unread", isRead).map((item) => item.ymd), ["2026-01-02", "2026-01-01"]);
  assert.equal(filterPastReadings(past, "all", isRead).length, 3);
  readDates.delete("2026-01-03");
  assert.equal(filterPastReadings(past, "unread", isRead).length, 3);
});

test("Workerなし・オフラインでも静的計画だけから過去一覧を生成できる", () => {
  const past = buildPastReadings(plan, resolveDisplayDate("?date=2026-03-02"));
  assert.equal(past[0].ymd, "2026-03-01");
  assert.equal(past.every((item) => item.passage && item.links.every((link) => link.bibleUrl && link.prsUrl)), true);
});

test("過去一覧は2028年の2月29日を含み、2100年には含まない", () => {
  const leapPast = buildPastReadings(plan, resolveDisplayDate("?date=2028-03-01"));
  const nonLeapPast = buildPastReadings(plan, resolveDisplayDate("?date=2100-03-01"));
  assert.equal(leapPast.some((item) => item.ymd === "2028-02-29"), true);
  assert.equal(nonLeapPast.some((item) => item.ymd === "2100-02-29"), false);
});

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(new URL(relativePath, import.meta.url), "utf8"));
}
