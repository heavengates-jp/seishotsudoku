import { getAnnouncementForDate, getJapanDateParts, getReadingForDate } from "../../app-core.js";

export const SCHEDULE_KEYS = Object.freeze({
  MORNING: "daily-0630",
  NOON: "weekday-1200",
  SUNDAY: "sunday-1300",
});

export function getScheduleSlot(now) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  const hour = Number(values.hour);
  const minute = Number(values.minute);

  if (hour === 6 && minute === 30) return SCHEDULE_KEYS.MORNING;
  if (values.weekday === "Sun" && hour === 13 && minute === 0) return SCHEDULE_KEYS.SUNDAY;
  if (values.weekday !== "Sun" && hour === 12 && minute === 0) return SCHEDULE_KEYS.NOON;
  return null;
}

export function buildNotification(plan, announcements, now) {
  const date = getJapanDateParts(now);
  const reading = getReadingForDate(plan, date);
  if (!reading) throw new Error("Reading plan entry not found");
  const announcement = getAnnouncementForDate(announcements, date);
  const bodyParts = [reading.passage];
  if (announcement?.text) bodyParts.push(announcement.text);
  return {
    date,
    payload: {
      title: "Heaven Gates 聖書通読",
      body: bodyParts.join("\n"),
      url: `./?date=${date.ymd}`,
    },
  };
}
