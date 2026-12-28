import { isPersonalPayment } from "@/lib/merchant";
import {
  PERSONAL_PAYMENTS,
  UNCATEGORIZED,
  type CategorySource,
  type ReviewReason,
  type RuleConditions,
} from "@/lib/types";

export interface Classifiable {
  accountId: string;
  amountCents: number;
  description: string;
  merchant: string | null;
  merchantKey: string;
  bankCategory: string | null;
}

export interface RuleLike {
  id: string;
  enabled: boolean;
  conditions: RuleConditions;
  categoryId: string;
}

export interface Classification {
  categoryId: string;
  categorySource: CategorySource;
  ruleId: string | null;
  reviewReason: ReviewReason | null;
}

export function ruleMatches(c: RuleConditions, t: Classifiable): boolean {
  const size = Math.abs(t.amountCents);
  if (c.text) {
    const text = `${t.merchant ?? ""} ${t.description}`.toLowerCase();
    if (!text.includes(c.text.toLowerCase())) return false;
  }
  if (c.merchantKey && c.merchantKey !== t.merchantKey) return false;
  if (c.minCents !== undefined && size < c.minCents) return false;
  if (c.maxCents !== undefined && size > c.maxCents) return false;
  if (c.direction === "out" && t.amountCents >= 0) return false;
  if (c.direction === "in" && t.amountCents <= 0) return false;
  if (c.accountId && c.accountId !== t.accountId) return false;
  return true;
}

/** A rule needs at least one real condition, or it would match everything. */
export const hasCondition = (c: RuleConditions) =>
  Boolean(c.text?.trim() || c.merchantKey || c.accountId) ||
  c.minCents !== undefined ||
  c.maxCents !== undefined ||
  c.direction !== undefined;

/** Common bank and Monarch category words, mapped to starter categories. */
const BANK_WORDS: [RegExp, string][] = [
  [
    /credit card payment|^transfers?$|account transfer|balance adjust/i,
    "transfer",
  ],
  [/paycheck|payroll|salary|wages|^income$|interest/i, "income"],
  [/grocer|supermarket/i, "groceries"],
  [/restaurant|dining|coffee|fast food|food (&|and) drink|^bars?\b/i, "dining"],
  [/rent\b|mortgage|housing/i, "housing"],
  [/utilit|electric|internet|phone|water|bills/i, "utilities"],
  [/gas\b|fuel|transit|transport|taxi|ride ?share|parking|auto/i, "transport"],
  [/travel|vacation|hotel|flight|airline|airfare/i, "travel"],
  [/subscription|streaming/i, "subscriptions"],
  [/health|medical|dentist|doctor|pharmacy|fitness|gym/i, "health"],
  [/entertainment|recreation|movies|music|events/i, "entertainment"],
  [/shopping|merchandise|clothing|electronics/i, "shopping"],
  [/gift|donation|charity/i, "gifts"],
  [/fee|charge/i, "fees"],
];

export function fromBankCategory(
  bankCategory: string | null,
  categories: { id: string; name: string }[],
): string | null {
  const text = bankCategory?.trim();
  if (!text) return null;
  const named = categories.find(
    (c) => c.name.toLowerCase() === text.toLowerCase(),
  );
  // A bank label must not stand in for the owner's answer.
  if (named)
    return named.id === UNCATEGORIZED || named.id === PERSONAL_PAYMENTS
      ? null
      : named.id;
  const id = BANK_WORDS.find(([p]) => p.test(text))?.[1];
  return categories.some((c) => c.id === id) ? (id ?? null) : null;
}

/**
 * Sorts a transaction the owner has not set by hand. A Venmo or Zelle payment
 * that no rule fits asks the owner, because the bank's category can't know.
 */
export function classify(
  t: Classifiable,
  rules: RuleLike[],
  categories: { id: string; name: string }[],
): Classification {
  const rule = rules.find((r) => r.enabled && ruleMatches(r.conditions, t));
  if (rule)
    return {
      categoryId: rule.categoryId,
      categorySource: "rule",
      ruleId: rule.id,
      reviewReason: null,
    };
  if (isPersonalPayment(t))
    return {
      categoryId: PERSONAL_PAYMENTS,
      categorySource: "personal",
      ruleId: null,
      reviewReason: "personal_payment",
    };
  const bank = fromBankCategory(t.bankCategory, categories);
  if (bank)
    return {
      categoryId: bank,
      categorySource: "bank",
      ruleId: null,
      reviewReason: null,
    };
  return {
    categoryId: UNCATEGORIZED,
    categorySource: "none",
    ruleId: null,
    reviewReason: "uncategorized",
  };
}
