import { z } from "zod";
import type { IncomingRow } from "@/lib/types";

/** The parts of Plaid's answers that the app uses. */
export const plaidTransaction = z.object({
  transaction_id: z.string(),
  pending_transaction_id: z.string().nullish(),
  account_id: z.string(),
  amount: z.number(),
  date: z.iso.date(),
  authorized_date: z.iso.date().nullish(),
  name: z.string().nullish(),
  original_description: z.string().nullish(),
  merchant_name: z.string().nullish(),
  personal_finance_category: z.object({ primary: z.string() }).nullish(),
  pending: z.boolean(),
});
export const plaidInvestment = z.object({
  investment_transaction_id: z.string(),
  account_id: z.string(),
  amount: z.number(),
  date: z.iso.date(),
  name: z.string(),
  type: z.string(),
  subtype: z.string().nullish(),
});

/** Plaid counts money out as positive. */
const cents = (amount: number) => Math.round(-amount * 100) || 0;

export const fromTransaction = (
  t: z.output<typeof plaidTransaction>,
  account: string,
): IncomingRow => {
  const text = t.original_description || t.name || t.merchant_name;
  return {
    account,
    externalId: t.transaction_id,
    pendingId: t.pending_transaction_id ?? null,
    // The day of the purchase, not the day the bank processed it.
    date: t.authorized_date ?? t.date,
    amountCents: cents(t.amount),
    description: (text?.trim() || "No description").slice(0, 500),
    merchant: t.merchant_name?.trim().slice(0, 200) || null,
    bankCategory: t.personal_finance_category?.primary.slice(0, 100) || null,
    status: t.pending ? "pending" : "posted",
  };
};

export const fromInvestment = (
  t: z.output<typeof plaidInvestment>,
  account: string,
): IncomingRow => ({
  account,
  externalId: t.investment_transaction_id,
  date: t.date,
  amountCents: cents(t.amount),
  description: (t.name.trim() || "No description").slice(0, 500),
  merchant: null,
  bankCategory: (t.subtype || t.type).slice(0, 100),
  status: "posted",
});
