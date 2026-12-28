/** Money is integer cents everywhere past the CSV reader. */

const DECIMAL = /^(\d+)?(?:\.(\d{1,2}))?$/;

/** Reads "$1,234.50", "-12.3", "(45.00)" or "12.00-". Null if unreadable. */
export function parseAmount(input: string): number | null {
  let s = input
    .trim()
    .replace(/[\s$,]/g, "")
    .replace(/[−–]/g, "-");
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/^[+-]/.test(s)) {
    if (s[0] === "-") negative = !negative;
    s = s.slice(1);
  } else if (s.endsWith("-")) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  const match = DECIMAL.exec(s);
  if (!match || (match[1] === undefined && match[2] === undefined)) return null;
  const cents =
    Number(match[1] ?? 0) * 100 + Number((match[2] ?? "").padEnd(2, "0") || 0);
  // The database column is a 32-bit integer.
  if (cents > 2_000_000_000) return null;
  return negative && cents !== 0 ? -cents : cents;
}

const withCents = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const whole = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export const formatCents = (cents: number) => withCents.format(cents / 100);
export const formatWhole = (cents: number) => whole.format(cents / 100);
/** Money in carries a plus sign, so direction never depends on color. */
export const formatSigned = (cents: number) =>
  cents > 0 ? `+${formatCents(cents)}` : formatCents(-cents);
