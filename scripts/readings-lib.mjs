export const TIMEZONE = "Asia/Tokyo";
export const SOURCE_YEAR = 2026;

const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"];
const BIBLE_URL_PATTERN = /^https:\/\/(?:www\.)?bible\.com\/bible\/83\/[0-9A-Z]+\.\d+(?:\.\d+)?\.JCB$/i;
const BIBLE_URL_PARTS = /^\/bible\/83\/([0-9A-Z]+)\.(\d+)(?:\.\d+)?\.JCB$/i;

export const BOOK_CODE_TO_PRS = Object.freeze({
  GEN: "gen", EXO: "exo", LEV: "lev", NUM: "num", DEU: "deu",
  JOS: "jos", JDG: "jdg", RUT: "rut", "1SA": "1sa", "2SA": "2sa",
  "1KI": "1ki", "2KI": "2ki", "1CH": "1ch", "2CH": "2ch", EZR: "ezr",
  NEH: "neh", EST: "est", JOB: "job", PSA: "psa", PRO: "pro",
  ECC: "ecc", SNG: "sng", ISA: "isa", JER: "jer", LAM: "lam",
  EZK: "ezk", DAN: "dan", HOS: "hos", JOL: "jol", AMO: "amo",
  OBA: "oba", JON: "jon", MIC: "mic", NAM: "nam", HAB: "hab",
  ZEP: "zep", HAG: "hag", ZEC: "zec", MAL: "mal", MAT: "mat",
  MRK: "mrk", LUK: "luk", JHN: "jhn", ACT: "act", ROM: "rom",
  "1CO": "1co", "2CO": "2co", GAL: "gal", EPH: "eph", PHP: "php",
  COL: "col", "1TH": "1th", "2TH": "2th", "1TI": "1ti", "2TI": "2ti",
  TIT: "tit", PHM: "phm", HEB: "heb", JAS: "jas", "1PE": "1pe",
  "2PE": "2pe", "1JN": "1jn", "2JN": "2jn", "3JN": "3jn", JUD: "jud",
  REV: "rev",
});

export function isLeapYear(year) {
  return year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0);
}

export function daysInYear(year) {
  return isLeapYear(year) ? 366 : 365;
}

export function excelSerialToUtcDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  const serial = Number(value);
  if (!Number.isFinite(serial)) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000);
}

export function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

export function weekdayJa(date) {
  return WEEKDAYS_JA[date.getUTCDay()];
}

export function splitUrlCell(value) {
  const lines = String(value ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const urls = [];
  const issues = [];
  for (const line of lines) {
    if (!/^https?:\/\//i.test(line)) {
      issues.push({ severity: "warning", code: "url_text_mixed", value: line });
      continue;
    }
    let parsed;
    try {
      parsed = new URL(line);
    } catch {
      issues.push({ severity: "error", code: "invalid_url", value: line });
      continue;
    }
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) {
      issues.push({ severity: "error", code: "invalid_url", value: line });
      continue;
    }
    urls.push(line);
    if (parsed.protocol !== "https:") issues.push({ severity: "warning", code: "insecure_url", value: line });
    if (/bible\.com$/i.test(parsed.hostname.replace(/^www\./i, "")) && !BIBLE_URL_PATTERN.test(line)) {
      issues.push({ severity: "warning", code: "suspicious_bible_url", value: line });
    }
  }
  return { urls, issues };
}

export function createReadingLinks(urls) {
  const links = [];
  const issues = [];
  for (const bibleUrl of urls) {
    let parsed;
    try {
      parsed = new URL(bibleUrl);
    } catch {
      issues.push({ severity: "error", code: "invalid_url", value: bibleUrl });
      continue;
    }
    const match = parsed.pathname.match(BIBLE_URL_PARTS);
    if (!match) {
      issues.push({ severity: "warning", code: "unsupported_bible_url_format", value: bibleUrl });
      continue;
    }
    const sourceBookCode = match[1].toUpperCase();
    const prsBookCode = BOOK_CODE_TO_PRS[sourceBookCode];
    if (!prsBookCode) {
      issues.push({ severity: "warning", code: "unsupported_book_code", value: sourceBookCode });
      continue;
    }
    links.push({
      bibleUrl,
      prsUrl: `https://prs.app/ja/bible/${prsBookCode}.${Number(match[2])}.jdb`,
    });
  }
  return { links, issues };
}

export function readingForDate(basePlan, year, month, day) {
  if (month === 2 && day === 29 && !isLeapYear(year)) return null;
  if (isLeapYear(year) && month === 2 && day === 28) {
    const urls = ["https://www.bible.com/bible/83/NUM.11.JCB"];
    return { month: 2, day: 28, passage: "民数記11-12", urls, links: createReadingLinks(urls).links };
  }
  if (isLeapYear(year) && month === 2 && day === 29) {
    const urls = ["https://www.bible.com/bible/83/NUM.13.JCB"];
    return { month: 2, day: 29, passage: "民数記13", urls, links: createReadingLinks(urls).links };
  }
  return basePlan.find((item) => item.month === month && item.day === day) ?? null;
}

export function expandPlanForYear(basePlan, year) {
  const expanded = [];
  const cursor = new Date(Date.UTC(year, 0, 1));
  while (cursor.getUTCFullYear() === year) {
    const reading = readingForDate(basePlan, year, cursor.getUTCMonth() + 1, cursor.getUTCDate());
    if (!reading) throw new Error(`読書計画がありません: ${isoDate(cursor)}`);
    expanded.push({
      date: isoDate(cursor),
      passage: reading.passage,
      urls: [...reading.urls],
      links: reading.links.map((link) => ({ ...link })),
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return expanded;
}

export function validateCalendarRows(rows, year = SOURCE_YEAR) {
  const issues = [];
  const byDate = new Map();
  for (const row of rows) {
    if (row.year !== year) continue;
    if (byDate.has(row.date)) issues.push({ severity: "error", code: "duplicate_date", date: row.date, row: row.rowNumber });
    else byDate.set(row.date, row);
    if (!row.passage.trim()) issues.push({ severity: "error", code: "empty_passage", date: row.date, row: row.rowNumber });
    if (row.weekday && row.weekday !== row.calculatedWeekday) {
      issues.push({ severity: "warning", code: "weekday_mismatch", date: row.date, row: row.rowNumber, value: `${row.weekday}（計算値: ${row.calculatedWeekday}）` });
    }
    for (const issue of [...row.urlIssues, ...row.linkIssues]) issues.push({ ...issue, date: row.date, row: row.rowNumber });
  }
  const cursor = new Date(Date.UTC(year, 0, 1));
  while (cursor.getUTCFullYear() === year) {
    const date = isoDate(cursor);
    if (!byDate.has(date)) issues.push({ severity: "error", code: "missing_date", date });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return issues;
}
