import { addMonths, daysInMonth } from "@/lib/dates";
import type { Flow } from "@/lib/spending";
import type { CategoryKind } from "@/lib/types";

/** Months before the one shown that say what's usual. */
export const USUAL_MONTHS = 6;

/** System categories hold what isn't sorted yet, so they get no target. */
export const canBudget = (c: { kind: CategoryKind; system: boolean }) =>
  c.kind === "expense" && !c.system;

export type BudgetState = "over" | "ahead" | "on" | "under";

const cents = (list: Flow[]) => list.reduce((n, f) => n + f.spent, 0);

/** The months before `month` that have any transactions, oldest first. */
export function pastMonths(all: Flow[], month: string): string[] {
  const active = new Set(all.map((f) => f.date.slice(0, 7)));
  return Array.from({ length: USUAL_MONTHS }, (_, i) =>
    addMonths(month, i - USUAL_MONTHS),
  ).filter((m) => active.has(m));
}

/** The middle month, so one unusual month doesn't count for much. */
export function usualCents(totals: number[]): number {
  if (!totals.length) return 0;
  const sorted = totals.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return Math.max(
    0,
    sorted.length % 2
      ? sorted[mid]
      : Math.round((sorted[mid - 1] + sorted[mid]) / 2),
  );
}

/**
 * How much of a month's spending has usually happened by the end of each day,
 * from 0 to 1. Rent is all on one day and groceries are spread out, so each
 * category has its own. Without two months to go by, every day is the same.
 */
export function usualShares(
  list: Flow[],
  past: string[],
  days: number,
): number[] {
  const byMonth = Map.groupBy(list, (f) => f.date.slice(0, 7));
  const known = past
    .map((m) => ({ m, flows: byMonth.get(m) ?? [] }))
    .map((p) => ({ ...p, total: cents(p.flows) }))
    .filter((p) => p.total > 0);
  let most = 0;
  return Array.from({ length: days }, (_, i) => {
    const day = i + 1;
    if (day === days) return 1;
    if (known.length < 2) return day / days;
    const sum = known.reduce((n, p) => {
      const until = Math.min(day, daysInMonth(p.m));
      const spent = cents(
        p.flows.filter((f) => Number(f.date.slice(8)) <= until),
      );
      return n + Math.min(1, Math.max(0, spent / p.total));
    }, 0);
    // A refund late in a month mustn't make the pace go down.
    most = Math.max(most, sum / known.length);
    return most;
  });
}

function stateOf(spent: number, target: number, pace: number): BudgetState {
  if (spent > target) return "over";
  // A few dollars either way is still on pace.
  const slack = Math.max(500, target * 0.05);
  if (spent > pace + slack) return "ahead";
  return spent < pace - slack ? "under" : "on";
}

/** Never says 100% while there's money left, or when there's none. */
export function percentOf(spent: number, target: number): number {
  const p = (Math.max(0, spent) / target) * 100;
  return spent > target ? Math.ceil(p) : Math.floor(p);
}

/** One month's spending against each category's target. */
export function budgetFor(
  all: Flow[],
  targets: ReadonlyMap<string, number>,
  month: string,
  /** Days so far: up to today, or all of a past month. */
  today: number,
) {
  const days = daysInMonth(month);
  const past = pastMonths(all, month);
  const byCategory = Map.groupBy(all, (f) => f.categoryId);
  const line = Array<number>(today).fill(0);
  const paceLine = Array<number>(days).fill(0);

  const lines = [...targets]
    .map(([categoryId, target]) => {
      const list = byCategory.get(categoryId) ?? [];
      const current = list.filter((f) => f.date.startsWith(month));
      const shares = usualShares(list, past, days);
      shares.forEach((s, i) => (paceLine[i] += s * target));
      for (const f of current)
        for (let d = Number(f.date.slice(8)); d <= today; d++)
          line[d - 1] += f.spent;
      const spent = cents(current);
      const pace = Math.round(shares[today - 1] * target);
      return {
        categoryId,
        target,
        spent,
        pace,
        percent: percentOf(spent, target),
        state: stateOf(spent, target, pace),
      };
    })
    .sort((a, b) => b.target - a.target);

  const target = lines.reduce((n, l) => n + l.target, 0);
  const spent = lines.reduce((n, l) => n + l.spent, 0);
  const pace = Math.round(paceLine[today - 1]);
  return {
    lines,
    line,
    paceLine: paceLine.map(Math.round),
    target,
    spent,
    pace,
    percent: target ? percentOf(spent, target) : 0,
    state: stateOf(spent, target, pace),
    /** Counting today. */
    daysLeft: days - today + 1,
    /** Spending in categories that have no target, largest first. */
    rest: [...byCategory]
      .filter(([id]) => !targets.has(id))
      .map(([categoryId, list]) => ({
        categoryId,
        spent: cents(list.filter((f) => f.date.startsWith(month))),
      }))
      .filter((r) => r.spent !== 0)
      .sort((a, b) => b.spent - a.spent),
  };
}
export type Budget = ReturnType<typeof budgetFor>;
