/** What an investment account was worth on past days: shares times price. */

export interface Security {
  id: string;
  ticker: string | null;
  /** Cash, or a fund that idle cash waits in. */
  cash: boolean;
}
export interface Holding {
  security: string;
  quantity: number;
  /** Per share. */
  price: number;
  cents: number;
}
export interface Trade {
  date: string;
  security: string | null;
  type: string;
  subtype: string;
  name: string;
  /** Positive when shares came in. Null when the bank doesn't say. */
  quantity: number | null;
  price: number | null;
  /** Positive when cash came in. */
  cents: number;
}

export interface Prices {
  /** Oldest first, and adjusted for later splits. */
  closes: { day: string; price: number }[];
  splits: { day: string; ratio: number }[];
}

export interface Position {
  day: string;
  /** Cash in cents. */
  cash: number;
  shares: Map<string, number>;
}

/** One stock or fund as the pages show it. */
export interface Held {
  securityId: string;
  account: string;
  name: string;
  ticker: string | null;
  cash: boolean;
  quantity: number;
  price: number;
  cents: number;
  costCents: number | null;
}

/** Adds up the same stock or fund across accounts, largest first. */
export function combine(list: Held[]): (Held & { accounts: string[] })[] {
  const groups = Map.groupBy(list, (h) =>
    h.cash ? "cash" : h.ticker ? `ticker ${h.ticker}` : h.securityId,
  );
  const add = (all: Held[], of: (h: Held) => number) =>
    all.reduce((n, h) => n + of(h), 0);
  return [...groups.values()]
    .map((all) => ({
      ...all[0],
      name: all[0].cash && all.length > 1 ? "Cash" : all[0].name,
      quantity: add(all, (h) => h.quantity),
      cents: add(all, (h) => h.cents),
      costCents: all.some((h) => h.costCents === null)
        ? null
        : add(all, (h) => h.costCents!),
      accounts: [...new Set(all.map((h) => h.account))],
    }))
    .sort((a, b) => b.cents - a.cents);
}

/** Fractions of a share that rounding can leave behind. */
const CRUMB = 0.01;

/**
 * The cash and shares held at the end of each day, worked back from today's.
 * Null when the trades don't explain what is held now.
 */
export function positionsOn(
  days: string[],
  known: { day: string; cents: number },
  securities: Security[],
  holdings: Holding[],
  trades: Trade[],
): Position[] | null {
  const isCash = new Map(securities.map((s) => [s.id, s.cash]));
  const owned = holdings.filter((h) => !isCash.get(h.security));
  const cashNow = known.cents - owned.reduce((n, h) => n + h.cents, 0);
  const result: Position[] = [];
  for (const day of days) {
    let cash = cashNow;
    const shares = new Map<string, number>();
    const add = (id: string, n: number) =>
      shares.set(id, (shares.get(id) ?? 0) + n);
    for (const h of owned) add(h.security, h.quantity);
    for (const t of trades) {
      if (t.date <= day || t.date > known.day) continue;
      const trade = t.type !== "cash" && t.type !== "fee";
      const inCash = t.security !== null && isCash.get(t.security);
      // Idle cash moving in and out of its fund is still cash.
      if (trade && /^(buy|sell)$/.test(t.type)) {
        if (inCash || /\bsweep\b/i.test(t.name)) continue;
      }
      const moved = trade && t.security !== null && !inCash;
      if (moved) {
        if (t.quantity === null) return null;
        add(t.security!, -t.quantity);
      }
      // Shares that are transferred in or out don't touch the cash.
      if (!(moved && t.type === "transfer")) cash -= t.cents;
    }
    for (const [id, n] of shares) {
      if (n < -CRUMB) return null;
      if (n < CRUMB) shares.delete(id);
    }
    result.push({ day, cash, shares });
  }
  return result;
}

const lastBy = <T extends { day: string }>(list: T[], day: string) =>
  list.findLast((x) => x.day <= day);

/** What each position was worth, in cents. */
export function valueOf(
  positions: Position[],
  securities: Security[],
  holdings: Holding[],
  trades: Trade[],
  prices: ReadonlyMap<string, Prices>,
  today: string,
): { day: string; cents: number }[] | null {
  const byId = new Map(securities.map((s) => [s.id, s]));
  /** Prices that the bank itself gave, oldest first. */
  const quoted = (id: string) => [
    ...trades
      .filter((t) => t.security === id && t.price)
      .map((t) => ({ day: t.date, price: t.price! }))
      .sort((a, b) => a.day.localeCompare(b.day)),
    ...holdings
      .filter((h) => h.security === id && h.price)
      .map((h) => ({ day: today, price: h.price })),
  ];
  const priceOn = (id: string, day: string): number | null => {
    const own = quoted(id);
    const market = prices.get(byId.get(id)?.ticker ?? "");
    const newest = own.at(-1);
    const check = newest && market && lastBy(market.closes, newest.day);
    // A ticker can belong to something else entirely.
    const same = check && Math.abs(check.price / newest.price - 1) < 0.15;
    const close = same && lastBy(market.closes, day);
    if (close) {
      // Share counts only change at a split if the bank lists it as a trade.
      const listed = trades.some(
        (t) => t.security === id && t.subtype === "split",
      );
      return market.splits
        .filter((s) => listed && s.day > day)
        .reduce((p, s) => p * s.ratio, close.price);
    }
    return (lastBy(own, day) ?? own[0])?.price ?? null;
  };
  const result = [];
  for (const { day, cash, shares } of positions) {
    let cents = cash;
    for (const [id, n] of shares) {
      const price = priceOn(id, day);
      if (price === null) return null;
      cents += n * price * 100;
    }
    result.push({ day, cents: Math.max(0, Math.round(cents)) });
  }
  return result;
}
