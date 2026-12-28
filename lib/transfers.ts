import { investmentKind, isCashWithdrawal, labelWords } from "@/lib/classify";
import { daysApart } from "@/lib/dates";
import { isPersonalPayment } from "@/lib/merchant";

export interface TransferLeg {
  id: string;
  accountId: string;
  investment: boolean;
  date: string;
  amountCents: number;
  description: string;
  merchant: string | null;
  bankCategory: string | null;
}

export interface OwnAccount {
  id: string;
  name: string;
  /** The last four digits, known for linked banks. */
  mask: string | null;
}

const MAX_DAYS = 5;

/** "Withdrawal to Robo Roth IRA - 7437", where 7437 is another account here. */
function namesOwnAccount(t: TransferLeg, accounts: OwnAccount[]): boolean {
  const other = /\b(?:to|from)\b(.*)/i.exec(t.description)?.[1].toLowerCase();
  if (!other) return false;
  return accounts.some(
    (a) =>
      a.id !== t.accountId &&
      ((a.mask !== null &&
        /^\d{4}$/.test(a.mask) &&
        new RegExp(`(?<!\\d)${a.mask}(?!\\d)`).test(other)) ||
        // One word, such as "Travel", could mean anything.
        (/\S\s+\S/.test(a.name) && other.includes(a.name.toLowerCase()))),
  );
}

/**
 * "own" reads like a transfer or card payment. "maybe" is money in that a bank
 * calls income, which is believed only when it left an investment account.
 */
function role(t: TransferLeg): "own" | "maybe" | null {
  if (t.investment) return investmentKind(t) === "transfer" ? "own" : null;
  // Only the owner knows what these were for.
  if (isPersonalPayment(t)) return null;
  // Cash in hand has no other side, whatever amount happens to match.
  if (isCashWithdrawal(t)) return null;
  const words = labelWords(t.bankCategory) || t.description;
  if (/transfer|loan payment|card payment/i.test(words)) return "own";
  return t.amountCents > 0 && /^income$|deposit/i.test(words) ? "maybe" : null;
}

/**
 * Finds money moved between two of the owner's accounts: equal and opposite
 * amounts a few days apart. Each transaction is used once, closest dates first.
 * One that names another of the owner's accounts doesn't need its other side,
 * which can arrive days later.
 */
export function ownTransfers(
  txns: TransferLeg[],
  accounts: OwnAccount[] = [],
): Set<string> {
  const legs = txns.flatMap((t) => {
    const r = role(t);
    return r && t.amountCents ? [{ t, r }] : [];
  });
  const pairs = [
    ...Map.groupBy(legs, (l) => Math.abs(l.t.amountCents)).values(),
  ]
    .flatMap((group) => {
      const ins = group.filter((l) => l.t.amountCents > 0);
      return group
        .filter((l) => l.t.amountCents < 0)
        .flatMap((out) =>
          ins
            .filter(
              (into) =>
                into.t.accountId !== out.t.accountId &&
                (into.r === "own" || out.t.investment),
            )
            .map((into) => ({
              ids: [out.t.id, into.t.id],
              days: daysApart(out.t.date, into.t.date),
              unsure: into.r === "maybe" ? 1 : 0,
            })),
        );
    })
    .filter((p) => p.days <= MAX_DAYS)
    .sort(
      (a, b) =>
        a.unsure - b.unsure ||
        a.days - b.days ||
        a.ids.join().localeCompare(b.ids.join()),
    );
  const used = new Set<string>();
  for (const { ids } of pairs)
    if (!ids.some((id) => used.has(id))) ids.forEach((id) => used.add(id));
  for (const { t, r } of legs)
    if (r === "own" && namesOwnAccount(t, accounts)) used.add(t.id);
  return used;
}
