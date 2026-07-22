export const TIMEZONE = "Asia/Tokyo";
export const ANNOUNCEMENT_YEAR = 2026;

const DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function isLeapYear(year) {
  return year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0);
}

export function getJapanDateParts(now = new Date()) {
  const parts = Object.fromEntries(
    DATE_FORMATTER.formatToParts(now)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  return withYmd(parts.year, parts.month, parts.day);
}

export function parseYmd(value) {
  const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
  return withYmd(year, month, day);
}

export function resolveDisplayDate(search, now = new Date()) {
  const requested = parseYmd(new URLSearchParams(search).get("date"));
  return requested ?? getJapanDateParts(now);
}

export function getReadingForDate(plan, { year, month, day }) {
  if (month === 2 && day === 29 && !isLeapYear(year)) return null;
  if (isLeapYear(year) && month === 2 && day === 28) {
    return leapReading(2, 28, "民数記11-12", 11);
  }
  if (isLeapYear(year) && month === 2 && day === 29) {
    return leapReading(2, 29, "民数記13", 13);
  }
  return plan.find((item) => item.month === month && item.day === day) ?? null;
}

export function getAnnouncementForDate(announcements, date) {
  if (date.year !== ANNOUNCEMENT_YEAR) return null;
  return announcements.find((item) => item.date === date.ymd) ?? null;
}

export function buildPastReadings(plan, displayDate) {
  const firstDay = Date.UTC(displayDate.year, 0, 1);
  const today = Date.UTC(displayDate.year, displayDate.month - 1, displayDate.day);
  const readings = [];

  for (let time = firstDay; time < today; time += 86_400_000) {
    const date = new Date(time);
    const parts = withYmd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    const reading = getReadingForDate(plan, parts);
    if (!reading) continue;
    readings.push({
      ...reading,
      ...parts,
      weekday: new Intl.DateTimeFormat("ja-JP", {
        timeZone: TIMEZONE,
        weekday: "short",
      }).format(date),
    });
  }

  return readings.reverse();
}

export function filterPastReadings(readings, mode, isRead) {
  if (mode === "all") return [...readings];
  return readings.filter((reading) => !isRead(reading.ymd));
}

export function passageLabels(passage, count) {
  if (count <= 1) return [passage];
  const labels = String(passage).trim().split(/\s+/).filter(Boolean);
  if (labels.length === count) return labels;
  return Array.from({ length: count }, (_, index) => `${passage}（${index + 1}）`);
}

export function formatJapaneseDate({ year, month, day }) {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function withYmd(year, month, day) {
  return {
    year,
    month,
    day,
    ymd: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

function leapReading(month, day, passage, chapter) {
  const bibleUrl = `https://www.bible.com/bible/83/NUM.${chapter}.JCB`;
  return {
    month,
    day,
    passage,
    urls: [bibleUrl],
    links: [{ bibleUrl, prsUrl: `https://prs.app/ja/bible/num.${chapter}.jdb` }],
  };
}
