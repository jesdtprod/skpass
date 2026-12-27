import { localParts } from "./dashboard-calc.js";

export const siteToday = (tz, now = new Date()) => localParts(now, tz).date;

const starts = new Map();
/** First instant of a calendar day in the site's zone, including DST transitions. */
export function siteDayStart(day, tz) {
  const key = `${tz}:${day}`;
  if (starts.has(key)) return starts.get(key);
  const reference = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(reference)) throw new RangeError("Invalid calendar date");
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dateAt = (ms) => {
    const p = Object.fromEntries(
      formatter.formatToParts(new Date(ms)).map((p) => [p.type, p.value]),
    );
    return `${p.year}-${p.month}-${p.day}`;
  };
  let lo = reference - 2 * 86400000;
  let hi = reference + 2 * 86400000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (dateAt(mid) < day) lo = mid;
    else hi = mid;
  }
  const result = new Date(hi).toISOString();
  if (starts.size >= 64) starts.clear();
  starts.set(key, result);
  return result;
}

/** Convert an admin-entered wall time in the site zone, never the browser's zone. */
export function siteLocalInstant(value, tz) {
  const target = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(target)) throw new RangeError("Enter a valid date and time");
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const wall = (ms) => {
    const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  };
  let guess = target;
  for (let i = 0; i < 4; i++) {
    const current = wall(guess);
    if (current === value) return new Date(guess).toISOString();
    guess += target - Date.parse(`${current}:00Z`);
  }
  throw new RangeError("That local time does not exist in the selected time zone");
}
