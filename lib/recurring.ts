import { addMonths, dayNumber, daysApart, daysInMonth } from "@/lib/dates";
import type { CategoryKind } from "@/lib/types";

export type Period = "month" | "year";

export interface Charge {
  id: string;
  date: string;
  /** Signed; negative is money out. */
  amountCents: number;
  merchantKey: string;
  label: string;
  account: string;
  categoryId: string;
  investment: boolean;
}

export interface Recurring {
  /** Its newest charge's id. */
  id: string;
  merchantKey: string;
  label: string;
  account: string;
  categoryId: string;
  period: Period;
  /** What to expect next time. Positive. */
  cents: number;
  /** The amount moves around, so `cents` is an average. */
  varies: boolean;
  /** The steady price before the newest charge changed it. */
  was: number | null;
  next: string;
  /** Newest first, with positive amounts. */
  charges: { id: string; date: string; cents: number }[];
}

/** A merchant's charges the owner said aren't recurring. */
export interface Hidden {
  merchantKey: string;
  period: Period;
  cents: number;
}

const RULES = {
  month: { gap: [26, 35], least: 3, grace: 10, months: 1 },
  year: { gap: [350, 380], least: 2, grace: 30, months: 12 },
} as const;
/** Paid once a month whatever the amount, which moves with use and season. */
const BILLS = new Set(["housing", "utilities"]);
/** Two charges at one price are enough here. */
const LIKELY = new Set([...BILLS, "subscriptions"]);
/** Regular visits look like subscriptions here, so the price has to repeat. */
const EVERYDAY = new Set([
  "dining",
  "groceries",
  "shopping",
  "transport",
  "travel",
  "gifts",
  "personal-payments",
  "uncategorized",
]);

/** Within a quarter of each other. */
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) / 4;

/** The same day some months later, or that month's last day. */
function monthsLater(date: string, n: number, day = Number(date.slice(8))) {
  const month = addMonths(date.slice(0, 7), n);
  return `${month}-${String(Math.min(day, daysInMonth(month))).padStart(2, "0")}`;
}

interface Paid extends Charge {
  cents: number;
}

/** Gas and electricity can be two charges days apart. They make one bill. */
function bills(list: Paid[]): Paid[] {
  const out: Paid[] = [];
  for (const c of list) {
    const last = out[out.length - 1];
    if (last && daysApart(last.date, c.date) <= 10)
      out[out.length - 1] = { ...c, cents: last.cents + c.cents };
    else out.push(c);
  }
  return out;
}

/** Links one merchant's charges that are one period apart, by closest amount. */
function chains(list: Paid[], period: Period): Paid[][] {
  const [low, high] = RULES[period].gap;
  const open: Paid[][] = [];
  for (const c of list) {
    const bill = period === "month" && BILLS.has(c.categoryId);
    const fits = open
      .filter((chain) => {
        const last = chain[chain.length - 1];
        const gap = daysApart(last.date, c.date);
        if (bill) return gap >= 18 && gap <= 65;
        if (gap >= low && gap <= high) return near(last.cents, c.cents);
        // One month can be missing when the price is the same on both sides.
        return (
          period === "month" &&
          gap >= 2 * low + 4 &&
          gap <= 2 * high - 4 &&
          last.cents === c.cents
        );
      })
      .sort((a, b) => {
        const off = (x: Paid[]) => Math.abs(x[x.length - 1].cents - c.cents);
        return off(a) - off(b);
      });
    if (fits[0]) fits[0].push(c);
    else open.push([c]);
  }
  return open;
}

function isRecurring(chain: Paid[], all: Paid[], period: Period): boolean {
  const { categoryId } = chain[chain.length - 1];
  const steps = chain.slice(1).map((c, i) => c.cents === chain[i].cents);
  const same = steps.filter(Boolean).length;
  const steady = same === steps.length;
  const least =
    LIKELY.has(categoryId) && steady ? 2 : (RULES[period].least as number);
  if (chain.length < least) return false;
  if (EVERYDAY.has(categoryId) && same * 2 < steps.length) return false;
  // Somewhere visited often has charges a month apart by chance.
  const [from, to] = [chain[0].date, chain[chain.length - 1].date];
  const between = all.filter(
    (c) =>
      c.date >= from &&
      c.date <= to &&
      (period === "year" ||
        BILLS.has(categoryId) ||
        near(c.cents, chain[chain.length - 1].cents)),
  );
  return between.length <= chain.length * 1.5;
}

/** What the next charge should cost, from the newest ones. */
function price(charges: { cents: number }[], period: Period) {
  const [a, b, c] = charges.map((x) => x.cents);
  if (a === b || b === undefined) return { cents: a, varies: false, was: null };
  if (b === c || period === "year") return { cents: a, varies: false, was: b };
  const recent = charges.slice(0, 3);
  const mean = recent.reduce((n, x) => n + x.cents, 0) / recent.length;
  return { cents: Math.round(mean), varies: true, was: null };
}

/**
 * Finds charges that repeat every month or year at about the same price.
 * `stopped` holds the ones whose next charge never came.
 */
export function findRecurring(
  txns: Charge[],
  kinds: ReadonlyMap<string, CategoryKind>,
  hidden: Hidden[],
  today: string,
) {
  const paid = txns
    .filter(
      (t) =>
        t.amountCents < 0 &&
        !t.investment &&
        t.categoryId !== "atm" &&
        (kinds.get(t.categoryId) ?? "expense") === "expense",
    )
    .map((t) => ({ ...t, cents: -t.amountCents }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const out = {
    active: [] as Recurring[],
    stopped: [] as Recurring[],
    hidden: [] as Recurring[],
  };
  for (const each of Map.groupBy(paid, (t) => t.merchantKey).values()) {
    const all = BILLS.has(each[each.length - 1].categoryId)
      ? bills(each)
      : each;
    let left = all;
    for (const period of ["month", "year"] as const) {
      for (const chain of chains(left, period)) {
        if (!isRecurring(chain, all, period)) continue;
        const used = new Set(chain.map((c) => c.id));
        left = left.filter((c) => !used.has(c.id));
        const last = chain[chain.length - 1];
        const { months, grace } = RULES[period];
        // A charge on the 31st comes on the 30th or 28th in shorter months.
        const day = Math.max(
          ...chain
            .slice(-3)
            .map((c) => Number(c.date.slice(8)))
            .filter((d) => Math.abs(d - Number(last.date.slice(8))) <= 3),
        );
        const charges = chain
          .map(({ id, date, cents }) => ({ id, date, cents }))
          .reverse();
        const item: Recurring = {
          id: last.id,
          merchantKey: last.merchantKey,
          label: last.label,
          account: last.account,
          categoryId: last.categoryId,
          period,
          ...price(charges, period),
          next: monthsLater(last.date, months, day),
          charges,
        };
        const late = dayNumber(today) - dayNumber(item.next);
        const unwanted = hidden.some(
          (h) =>
            h.merchantKey === item.merchantKey &&
            h.period === period &&
            (BILLS.has(item.categoryId) || near(h.cents, item.cents)),
        );
        out[unwanted ? "hidden" : late > grace ? "stopped" : "active"].push(
          item,
        );
      }
    }
  }
  const soonest = (a: Recurring, b: Recurring) =>
    a.next.localeCompare(b.next) || b.cents - a.cents;
  out.active.sort(soonest);
  out.hidden.sort(soonest);
  out.stopped.sort((a, b) => b.next.localeCompare(a.next));
  // One that came back, or was found in pieces, is only listed once.
  const seen = [...out.active, ...out.hidden];
  const stopped = out.stopped.filter((r) => {
    const again = seen.some(
      (s) =>
        s.merchantKey === r.merchantKey &&
        s.period === r.period &&
        (BILLS.has(r.categoryId) || near(s.cents, r.cents)),
    );
    if (!again) seen.push(r);
    return !again && daysApart(r.next, today) <= 365;
  });
  return { ...out, stopped };
}
