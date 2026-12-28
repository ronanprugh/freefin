import {
  INVESTMENT_INCOME,
  TRANSFER,
  type CategoryKind,
  type CategorySource,
  type SplitPart,
} from "@/lib/types";

export interface SpendTxn {
  date: string;
  amountCents: number;
  categoryId: string;
  categorySource: CategorySource;
  label: string;
  splits: SplitPart[];
}

export interface Flow {
  date: string;
  categoryId: string;
  label: string;
  /** Positive is money spent; a refund is negative. */
  spent: number;
  earned: number;
}

/** Breaks transactions into the amounts that count, one per category. */
export function flows(
  txns: SpendTxn[],
  kinds: ReadonlyMap<string, CategoryKind>,
): Flow[] {
  return txns.flatMap((t) => {
    // Money in that nobody has sorted may be a friend's share, or the owner's
    // own savings. Counting it would hide real spending, so it waits.
    const unsorted =
      t.categorySource === "personal" || t.categorySource === "none";
    if (unsorted && t.amountCents > 0) return [];
    const parts = t.splits.length
      ? t.splits
      : [{ categoryId: t.categoryId, amountCents: t.amountCents }];
    return parts.flatMap((p) => {
      const kind = kinds.get(p.categoryId) ?? "expense";
      if (kind === "transfer") return [];
      return [
        {
          date: t.date,
          categoryId: p.categoryId,
          label: t.label,
          spent: kind === "expense" ? -p.amountCents : 0,
          earned: kind === "income" ? p.amountCents : 0,
        },
      ];
    });
  });
}

/** Money put into investment accounts, less money taken out, and earnings. */
export function investing(
  txns: (Pick<SpendTxn, "date" | "amountCents" | "categoryId"> & {
    investment: boolean;
  })[],
  month: string,
) {
  const sum = (categoryId: string) =>
    txns
      .filter(
        (t) =>
          t.investment &&
          t.categoryId === categoryId &&
          t.date.startsWith(month),
      )
      .reduce((n, t) => n + t.amountCents, 0);
  return { added: sum(TRANSFER), earned: sum(INVESTMENT_INCOME) };
}

const total = (list: Flow[], pick: "spent" | "earned") =>
  list.reduce((n, f) => n + f[pick], 0);

function rank(list: Flow[], by: "categoryId" | "label") {
  const sums = new Map<string, number>();
  for (const f of list) sums.set(f[by], (sums.get(f[by]) ?? 0) + f.spent);
  return [...sums]
    .filter(([, cents]) => cents !== 0)
    .map(([key, cents]) => ({ key, cents }))
    .sort((a, b) => b.cents - a.cents);
}

/** Running total for each day, 1 through `days`. */
function running(list: Flow[], days: number): number[] {
  const perDay = Array<number>(days).fill(0);
  for (const f of list) {
    const d = Number(f.date.slice(8)) - 1;
    if (d < days) perDay[d] += f.spent;
  }
  let sum = 0;
  return perDay.map((n) => (sum += n));
}

export function summarize(
  all: Flow[],
  month: string,
  months: string[],
  /** Days of `month` to show: up to today, or all of a past month. */
  days: number,
  previousDays: number,
) {
  const byMonth = Map.groupBy(all, (f) => f.date.slice(0, 7));
  const current = byMonth.get(month) ?? [];
  const at = months.indexOf(month);
  const before = byMonth.get(months[at - 1]) ?? [];
  const line = running(current, days);
  const previousLine = running(before, previousDays);
  return {
    spent: total(current, "spent"),
    earned: total(current, "earned"),
    line,
    previousLine,
    /** Against the same day last month; null with nothing to compare. */
    difference: before.length
      ? (line.at(-1) ?? 0) -
        (previousLine[Math.min(days, previousDays) - 1] ?? 0)
      : null,
    categories: rank(current, "categoryId"),
    merchants: rank(current, "label")
      .filter((m) => m.cents > 0)
      .slice(0, 6),
    trend: months.map((m) => ({
      month: m,
      spent: total(byMonth.get(m) ?? [], "spent"),
    })),
  };
}
export type Summary = ReturnType<typeof summarize>;
