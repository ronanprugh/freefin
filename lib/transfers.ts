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

const MAX_DAYS = 5;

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
 */
export function ownTransfers(txns: TransferLeg[]): Set<string> {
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
  return used;
}
