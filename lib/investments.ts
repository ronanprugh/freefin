import { labelWords } from "@/lib/classify";
import { daysApart } from "@/lib/dates";
import { INVESTMENT_ACTIVITY, INVESTMENT_INCOME, TRANSFER } from "@/lib/types";

export interface InvestTxn {
  id: string;
  date: string;
  account: string;
  description: string;
  bankCategory: string | null;
  amountCents: number;
  categoryId: string;
}

/** Payments from one fund in one month, or one line of recent activity. */
export interface Payment {
  name: string;
  account: string;
  cents: number;
  count: number;
  first: string;
  last: string;
  reinvested: boolean;
}

export interface Activity {
  key: string;
  date: string;
  account: string;
  name: string;
  what: string;
  cents: number;
}

const isReinvestment = (t: InvestTxn) =>
  t.amountCents < 0 &&
  /reinvest/i.test(`${t.description} ${t.bankCategory ?? ""}`);
/** Idle cash moving in and out of a holding fund, which isn't investing. */
const isSweep = (t: InvestTxn) => /\bsweep\b/i.test(t.description);

const SMALL = new Set(["and", "of", "the"]);
const CAPITALS = new Set(["ETF", "S&P", "US", "USA", "REIT", "ESG"]);

/** The fund or company in a broker's description, or null if none is named. */
export function securityName(description: string): string | null {
  const ticker = /^(?:buy|sell) - (?:buy|sell) (\S+)$/i.exec(description);
  if (ticker) return ticker[1].toUpperCase();
  if (/^\w+ - /.test(description)) return null;
  const name = description
    .replace(
      /\s(RD [\d•]|RECORD\b|REINVEST|AVG PRICE|UNSOLICITED|SOLICITED|WE ARE ACTING|[SL]T CAP-GAIN|DIV(IDEND)? (ON|RATE)|PROSPECTUS|MONTHLY INTEREST|INTRA-DAY).*$/i,
      "",
    )
    .replace(/\b\w+ STR(EET)? TR(UST)?\b/i, "")
    .replace(/\bFD\b/i, "FUND")
    .replace(/( COM)?,? (CORP|INC|CO|LTD|PLC)\.?(-NEW)?$/i, "")
    .trim();
  if (!name) return null;
  // Names already in mixed case are left alone.
  if (/[a-z]/.test(name)) return name;
  return name
    .split(/\s+/)
    .map((w, i) =>
      CAPITALS.has(w)
        ? w
        : i && SMALL.has(w.toLowerCase())
          ? w.toLowerCase()
          : w[0] + w.slice(1).toLowerCase(),
    )
    .join(" ");
}

function incomeName(t: InvestTxn): string {
  if (/securit\w+ lending/i.test(t.description)) return "Securities lending";
  if (isSweep(t)) return "Interest on cash";
  return (
    securityName(t.description) ??
    (/interest/i.test(labelWords(t.bankCategory))
      ? "Interest"
      : "Dividends, fund not named")
  );
}

/** Pairs each payment with the purchase it was turned into straight away. */
function reinvested(txns: InvestTxn[]): Set<string> {
  const left = new Set(txns.filter(isReinvestment));
  const found = new Set<string>();
  for (const t of txns.filter((x) => x.categoryId === INVESTMENT_INCOME)) {
    const name = securityName(t.description);
    const [best] = [...left]
      .filter(
        (b) =>
          b.account === t.account &&
          // Share rounding can leave a cent or two behind.
          Math.abs(b.amountCents + t.amountCents) <= 2 &&
          daysApart(b.date, t.date) <= 3 &&
          securityName(b.description) === name,
      )
      .sort(
        (a, b) =>
          Math.abs(a.amountCents + t.amountCents) -
          Math.abs(b.amountCents + t.amountCents),
      );
    if (!best) continue;
    left.delete(best);
    found.add(t.id);
  }
  return found;
}

const sum = (list: { amountCents: number }[]) =>
  list.reduce((n, t) => n + t.amountCents, 0);

function movement(txns: InvestTxn[]) {
  const moves = txns.filter((t) => t.categoryId === TRANSFER);
  return {
    added: sum(moves.filter((t) => t.amountCents > 0)),
    // Added to 0 so that nothing taken out isn't shown as "-0".
    taken: 0 - sum(moves.filter((t) => t.amountCents < 0)),
    income: sum(txns.filter((t) => t.categoryId === INVESTMENT_INCOME)),
    fees: 0 - sum(txns.filter((t) => t.categoryId === "fees")),
  };
}

function payments(txns: InvestTxn[], again: Set<string>): Payment[] {
  const groups = Map.groupBy(txns, (t) => `${incomeName(t)}|${t.account}`);
  return [...groups.values()]
    .map((list) => {
      const dates = list.map((t) => t.date).sort();
      return {
        name: incomeName(list[0]),
        account: list[0].account,
        cents: sum(list),
        count: list.length,
        first: dates[0],
        last: dates[dates.length - 1],
        reinvested: list.every((t) => again.has(t.id)),
      };
    })
    .sort((a, b) => b.cents - a.cents);
}

const totals = (txns: InvestTxn[]) =>
  [...Map.groupBy(txns, (t) => securityName(t.description) ?? "Not named")]
    .map(([name, list]) => ({ name, cents: Math.abs(sum(list)) }))
    .sort((a, b) => b.cents - a.cents);

function activity(txns: InvestTxn[], again: Set<string>): Activity[] {
  const lines = txns.flatMap((t): Omit<Activity, "key">[] => {
    const line = (name: string, what: string) => [
      { date: t.date, account: t.account, name, what, cents: t.amountCents },
    ];
    if (t.categoryId === INVESTMENT_INCOME)
      return line(incomeName(t), again.has(t.id) ? "Reinvested" : "Paid");
    // Shown with the payment that bought it.
    if (isReinvestment(t) || isSweep(t)) return [];
    if (t.categoryId === TRANSFER)
      return line(t.amountCents > 0 ? "Money added" : "Money taken out", "");
    if (t.categoryId === INVESTMENT_ACTIVITY)
      return line(
        securityName(t.description) ?? "Trade",
        t.amountCents < 0 ? "Bought" : "Sold",
      );
    return line(t.categoryId === "fees" ? "Fee" : t.description, "");
  });
  // An automatic account buys many funds at once, so a day's trades are one line.
  const key = (l: Omit<Activity, "key">) =>
    [
      l.date,
      l.account,
      l.what,
      l.what === "Bought" || l.what === "Sold" ? "" : l.name,
    ].join("|");
  return [...Map.groupBy(lines, key)].map(([key, list]) => {
    const names = new Set(list.map((l) => l.name)).size;
    return {
      ...list[0],
      key,
      name: names > 1 ? `${names} investments` : list[0].name,
      cents: list.reduce((n, l) => n + l.cents, 0),
    };
  });
}

/** Everything the Investments page shows for one year. */
export function investmentYear(
  all: InvestTxn[],
  year: string,
  accounts: string[],
  lastMonth: string,
) {
  const again = reinvested(all);
  const txns = all
    .filter((t) => t.date.startsWith(year))
    .sort((a, b) => b.date.localeCompare(a.date));
  const trades = txns.filter(
    (t) =>
      t.categoryId === INVESTMENT_ACTIVITY && !isReinvestment(t) && !isSweep(t),
  );
  const income = txns.filter((t) => t.categoryId === INVESTMENT_INCOME);
  const months = Array.from(
    { length: 12 },
    (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`,
  ).filter((m) => m <= lastMonth);
  return {
    ...movement(txns),
    reinvested: sum(income.filter((t) => again.has(t.id))),
    months: months.map((month) => ({
      month,
      ...movement(txns.filter((t) => t.date.startsWith(month))),
    })),
    accounts: accounts.map((name) => ({
      name,
      ...movement(txns.filter((t) => t.account === name)),
    })),
    payouts: [...Map.groupBy(income, (t) => t.date.slice(0, 7))].map(
      ([month, list]) => ({
        month,
        cents: sum(list),
        payments: payments(list, again),
      }),
    ),
    bought: totals(trades.filter((t) => t.amountCents < 0)),
    sold: totals(trades.filter((t) => t.amountCents > 0)),
    recent: activity(txns, again).slice(0, 8),
  };
}
