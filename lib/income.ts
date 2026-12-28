import { addMonths, daysApart } from "@/lib/dates";
import { flows, type SpendTxn } from "@/lib/spending";
import { INVESTMENT_INCOME, type CategoryKind } from "@/lib/types";

export interface IncomeTxn extends SpendTxn {
  description: string;
  bankCategory: string | null;
  account: string;
  investment: boolean;
}

export interface Source {
  name: string;
  cents: number;
  /** The middle payment, which one odd payment can't pull up or down. */
  typical: number;
  /** Newest first. */
  payments: Payment[];
}

/** One payment, which may have been split between accounts. */
interface Payment {
  date: string;
  cents: number;
  accounts: string[];
}

interface Deposit {
  name: string;
  date: string;
  cents: number;
  account: string;
}

export const PAYCHECKS = "Paychecks";
const CAPITALS = new Set(["IRS", "US", "USA", "LLC", "LLP", "SSA", "VA"]);
const SMALL = new Set(["and", "of", "the", "from"]);

/**
 * Who paid, from a bank's line of text. It only cuts from the two ends, so
 * searching transactions for the result still finds them.
 */
export function payerName(label: string): string {
  const name = label
    .replace(/\s(PPD|WEB|CCD|CTX|TEL) ID:.*$/i, "")
    // A payment's reference number, which would make every one a new payer.
    .replace(/(\s#\s*\d+|\s(?=\S*\d)[a-z\d]{8,})$/i, "")
    .replace(/^\d{4,}\s+/, "")
    .replace(
      /\s(DIR(ECT)? DEP(OSIT)?|PAYROLL|SALARY|\S*TAX ?(RFD|REF|REFUND))$/i,
      "",
    )
    .trim();
  if (!name) return label;
  // Names already in mixed case are left alone.
  if (/[a-z]/.test(name)) return name;
  return name
    .split(/\s+/)
    .map((w, i) =>
      CAPITALS.has(w) || /\..*\./.test(w)
        ? w
        : i && SMALL.has(w.toLowerCase())
          ? w.toLowerCase()
          : w[0] + w.slice(1).toLowerCase(),
    )
    .join(" ");
}

/** The sort of income, for the category that every kind shares. */
export function incomeType(
  t: Pick<IncomeTxn, "label" | "description" | "bankCategory">,
): string {
  const text = `${t.label} ${t.description} ${t.bankCategory ?? ""}`;
  if (/tax[ _]?(ref|rfd)|\birs treas/i.test(text)) return "Tax refunds";
  if (/payroll|paycheck|salary|\bwages\b|\bdir(ect)? dep/i.test(text))
    return PAYCHECKS;
  if (/\binterest\b/i.test(text)) return "Interest";
  return "Other income";
}

const sum = (list: { cents: number }[]) =>
  list.reduce((n, x) => n + x.cents, 0);
const byCents = (a: { cents: number }, b: { cents: number }) =>
  b.cents - a.cents;

function median(list: number[]): number {
  const s = [...list].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** Some banks post direct deposits early, more so before a weekend. */
const SAME_PAYDAY = 4;

/** Joins the parts of a paycheck that was split between accounts. */
function payments(list: Deposit[]): Payment[] {
  const found: Payment[] = [];
  for (const d of [...list].sort((a, b) => a.date.localeCompare(b.date))) {
    const same = found.find(
      (p) =>
        daysApart(p.date, d.date) <= SAME_PAYDAY &&
        !p.accounts.includes(d.account),
    );
    if (same) {
      same.cents += d.cents;
      same.accounts.push(d.account);
    } else found.push({ date: d.date, cents: d.cents, accounts: [d.account] });
  }
  return found.reverse();
}

function sources(list: Deposit[]): Source[] {
  return [...Map.groupBy(list, (d) => d.name.toLowerCase()).values()]
    .map((same) => {
      const paid = payments(same);
      return {
        name: same[0].name,
        cents: sum(same),
        typical: median(paid.map((p) => p.cents)),
        payments: paid,
      };
    })
    .sort(byCents);
}

/** Money in that nobody has sorted. `flows` leaves it out of every total. */
const isWaiting = (t: IncomeTxn) =>
  t.amountCents > 0 &&
  !t.investment &&
  (t.categorySource === "none" || t.categorySource === "personal");

/** Everything the Income page shows for a year ("2026") or month ("2026-12"). */
export function incomeFor(
  all: IncomeTxn[],
  categories: { id: string; name: string; kind: CategoryKind }[],
  period: string,
  thisMonth: string,
) {
  const kinds = new Map(categories.map((c) => [c.id, c.kind]));
  const names = new Map(categories.map((c) => [c.id, c.name]));
  // One bank writes "ACME PAYROLL" and another only "ACME" for the same job.
  const employers = new Set(
    all
      .filter((t) => t.amountCents > 0 && incomeType(t) === PAYCHECKS)
      .map((t) => payerName(t.label).toLowerCase()),
  );
  const typeOf = (t: IncomeTxn) =>
    employers.has(payerName(t.label).toLowerCase()) ? PAYCHECKS : incomeType(t);
  const everything = all.flatMap((t) =>
    flows([t], kinds)
      .filter((f) => f.earned !== 0)
      .map((f) => ({
        date: t.date,
        cents: f.earned,
        name: payerName(t.label),
        account: t.account,
        type:
          f.categoryId === "income"
            ? typeOf(t)
            : (names.get(f.categoryId) ?? "Other income"),
      })),
  );
  const income = everything.filter((x) => x.date.startsWith(period));

  // Months before the first transaction would drag the average down.
  const start = all
    .reduce((first, t) => (t.date < first ? t.date : first), "9999-12")
    .slice(0, 7);
  const oneMonth = period.length > 4;
  const last = oneMonth ? period : `${period}-12`;
  const months = Array.from({ length: 12 }, (_, i) => addMonths(last, i - 11))
    .filter((m) => m <= thisMonth && (!oneMonth || m >= start || m === period))
    .map((month) => {
      const list = everything.filter((x) => x.date.startsWith(month));
      const pay = sum(list.filter((x) => x.type === PAYCHECKS));
      return { month, pay, other: sum(list) - pay };
    });
  // A single month is compared with the ones before it.
  const full = months.filter(
    (m) => m.month < thisMonth && m.month >= start && m.month !== period,
  );
  const waiting = all.filter((t) => t.date.startsWith(period) && isWaiting(t));
  return {
    total: sum(income),
    average: full.length
      ? Math.round(full.reduce((n, m) => n + m.pay + m.other, 0) / full.length)
      : null,
    /** The year's months, or up to a year ending with the month asked for. */
    months,
    types: [...Map.groupBy(income, (x) => x.type)]
      .map(([name, list]) => ({
        name,
        cents: sum(list),
        sources: sources(list),
      }))
      .sort(byCents),
    invested: all
      .filter(
        (t) =>
          t.investment &&
          t.categoryId === INVESTMENT_INCOME &&
          t.date.startsWith(period),
      )
      .reduce((n, t) => n + t.amountCents, 0),
    waiting: {
      count: waiting.length,
      cents: waiting.reduce((n, t) => n + t.amountCents, 0),
      sources: sources(
        waiting.map((t) => ({
          name: payerName(t.label),
          account: t.account,
          date: t.date,
          cents: t.amountCents,
        })),
      ),
    },
  };
}
