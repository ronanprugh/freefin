/** What accounts are worth over time. Money owed is negative. */

export interface Point {
  day: string;
  cents: number;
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
  const totals = days.map((day) => ({ day, cents: 0 }));
  for (const { live, balances } of accounts) {
    const last = balances.at(-1);
    if (!last) continue;
    let next = 0;
    for (const total of totals) {
      while (balances[next]?.day <= total.day) next++;
      const stopped = !live && (total.day > last.day || total.day === newest);
      if (next && !stopped) total.cents += balances[next - 1].cents;
    }
  }
  return totals;
}

/** What the accounts add up to now. Null when none has a balance. */
export function totalNow(accounts: Tracked[]): number | null {
  const now = accounts.flatMap((a) => (a.live && a.balances.at(-1)) || []);
  return now.length ? now.reduce((n, b) => n + b.cents, 0) : null;
}
