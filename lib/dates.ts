/** Dates are plain YYYY-MM-DD strings, so no time zone can shift them. */

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

function build(y: number, m: number, d: number): string | null {
  const year = y < 100 ? 2000 + y : y;
  const t = new Date(Date.UTC(year, m - 1, d));
  if (
    year < 1990 ||
    year > 2100 ||
    t.getUTCMonth() !== m - 1 ||
    t.getUTCDate() !== d
  )
    return null;
  return t.toISOString().slice(0, 10);
}

/** Reads ISO, US month-first and "Dec 3, 2026" dates. Null if unreadable. */
export function parseDate(input: string): string | null {
  const s = input.trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})(?: .*)?$/.exec(s);
  if (m) return build(Number(m[3]), Number(m[1]), Number(m[2]));
  m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/.exec(s);
  if (m) {
    const month = MONTHS.indexOf(m[1].toLowerCase()) + 1;
    return month ? build(Number(m[3]), month, Number(m[2])) : null;
  }
  return null;
}

export const dayNumber = (date: string) => Date.parse(date) / 86_400_000;
export const daysApart = (a: string, b: string) =>
  Math.abs(dayNumber(a) - dayNumber(b));

export const addDays = (date: string, n: number) =>
  new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

export function today(timeZone = "America/Chicago", now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export const isMonth = (s: unknown): s is string =>
  typeof s === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(s);

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** The same day a month earlier, or that month's last day. */
export function monthBefore(date: string): string {
  const month = addMonths(date.slice(0, 7), -1);
  const day = Math.min(Number(date.slice(8)), daysInMonth(month));
  return `${month}-${String(day).padStart(2, "0")}`;
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const format = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options });
  return (date: string) => f.format(new Date(`${date}T00:00:00Z`));
};
export const formatDay = format({ month: "short", day: "numeric" });
export const formatDate = format({
  month: "short",
  day: "numeric",
  year: "numeric",
});
const weekday = format({ weekday: "short" });
/** For a transaction: Dec 28, 2026 (Mon) */
export const formatTxnDate = (date: string) =>
  `${formatDate(date)} (${weekday(date)})`;
const longMonth = format({ month: "long", year: "numeric" });
const shortMonth = format({ month: "short" });
export const formatMonth = (month: string) => longMonth(`${month}-01`);
export const formatMonthShort = (month: string) => shortMonth(`${month}-01`);
