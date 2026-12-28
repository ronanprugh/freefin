/** What accounts are worth over time. Money owed is negative. */
import { addMonths } from "@/lib/dates";
import { TRANSFER, type AccountKind } from "@/lib/types";

export interface Point {
  day: string;
  cents: number;
  /** Worked out from transactions, not reported by the bank. */
  estimated: boolean;
}

/**
 * An account's balance at the end of the first day of each month, worked back
 * from a known balance by taking away what happened since. Past prices aren't
 * known, so an investment account only follows money moved in and out.
 */
export function monthsBefore(
  known: { day: string; cents: number },
  from: string,
  before: string,
  investment: boolean,
  txns: { date: string; amountCents: number; categoryId: string }[],
): { day: string; cents: number }[] {
  const moves = txns.filter((t) => !investment || t.categoryId === TRANSFER);
  const marks = [];
  for (let m = from.slice(0, 7); `${m}-01` < before; m = addMonths(m, 1)) {
    const day = `${m}-01`;
    if (day < from) continue;
    const since = moves
      .filter((t) => t.date > day && t.date <= known.day)
      .reduce((n, t) => n + t.amountCents, 0);
    const cents = known.cents - since;
    // Losses since then could otherwise make it look like a debt.
    marks.push({ day, cents: investment ? Math.max(0, cents) : cents });
  }
  return marks;
}

export interface Tracked {
  /** Still synced. Once it isn't, its last balance stops counting. */
  live: boolean;
  /** At most one a day, oldest first. */
  balances: Point[];
}

/**
 * The accounts' total for each day that any of them has a balance. A bank that
 * misses a day keeps its last balance, so the total doesn't dip.
 */
export function totalByDay(accounts: Tracked[]): Point[] {
  const days = [
    ...new Set(accounts.flatMap((a) => a.balances.map((b) => b.day))),
  ].sort();
  const newest = days.at(-1);
  const totals = days.map((day) => ({ day, cents: 0, estimated: false }));
  for (const { live, balances } of accounts) {
    const last = balances.at(-1);
    if (!last) continue;
    let next = 0;
    for (const total of totals) {
      while (balances[next]?.day <= total.day) next++;
      const stopped = !live && (total.day > last.day || total.day === newest);
      if (!next || stopped) continue;
      total.cents += balances[next - 1].cents;
      total.estimated ||= balances[next - 1].estimated;
    }
  }
  return totals;
}

/** Says how the estimated part of these accounts was worked out. */
export function estimateNote(
  accounts: { kind: AccountKind; priced: boolean; balances: Point[] }[],
): string {
  const invested = accounts.filter(
    (a) => a.kind === "investment" && a.balances.some((b) => b.estimated),
  );
  const cash = accounts.some((a) => a.kind !== "investment");
  return [
    cash && "worked out from your transactions.",
    invested.some((a) => a.priced) &&
      "Investments use the shares you held and their prices that day.",
    invested.some((a) => !a.priced) &&
      "Some investments only follow money moved in and out, because past prices weren't available.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** What the accounts add up to now. Null when none has a balance. */
export function totalNow(accounts: Tracked[]): number | null {
  const now = accounts.flatMap((a) => (a.live && a.balances.at(-1)) || []);
  return now.length ? now.reduce((n, b) => n + b.cents, 0) : null;
}

export const GROUPS = [
  "Checking",
  "Savings",
  "Investments",
  "Cards and loans",
] as const;

/** Kinds of cash account that are for spending from. */
const EVERYDAY = ["checking", "cash management", "prepaid", "paypal", "ebt"];

/** Which group an account is listed in. */
export function groupOf(a: {
  owed: boolean;
  kind: AccountKind;
  subtype: string | null;
  original: string;
}): (typeof GROUPS)[number] {
  if (a.owed) return "Cards and loans";
  if (a.kind === "investment") return "Investments";
  // Its name is the best clue until a sync brings the type.
  const everyday = a.subtype
    ? EVERYDAY.includes(a.subtype)
    : /checking/i.test(a.original);
  return everyday ? "Checking" : "Savings";
}
