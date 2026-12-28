import { isPersonalPayment } from "@/lib/merchant";
import {
  ATM,
  INVESTMENT_ACTIVITY,
  INVESTMENT_INCOME,
  PERSONAL_PAYMENTS,
  TRANSFER,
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
  /** In an investment account. */
  investment?: boolean;
  /** Has its other side in another of the owner's accounts. */
  ownTransfer?: boolean;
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

/** Plaid labels look like FOOD_AND_DRINK. */
export const labelWords = (label: string | null) =>
  label?.trim().replaceAll("_", " ") ?? "";

/** Cash taken out. The bank's charge for it is a fee instead. */
export const isCashWithdrawal = (
  t: Pick<Classifiable, "amountCents" | "description">,
) =>
  t.amountCents < 0 &&
  /\batm\b.*withdr|withdr.*\batm\b|cash withdr/i.test(t.description) &&
  !/\bfees?\b/i.test(t.description);

/** What happened inside an investment account. */
export function investmentKind(
  t: Pick<Classifiable, "amountCents" | "bankCategory" | "description">,
): "activity" | "income" | "fee" | "transfer" {
  const text = labelWords(t.bankCategory) || t.description;
  // Checked first, because "dividend reinvestment" is a purchase.
  if (
    /reinvest|\b(buy|bought|sell|sold)\b|purchase|redemption|sweep/i.test(text)
  )
    return "activity";
  if (/\bfees?\b/i.test(text)) return "fee";
  if (/dividend|interest|capital gain/i.test(text))
    return t.amountCents > 0 ? "income" : "activity";
  return /transfer|deposit|withdraw|contribution|rollover|\bach\b/i.test(text)
    ? "transfer"
    : "activity";
}

const INVESTMENT_CATEGORY = {
  activity: INVESTMENT_ACTIVITY,
  income: INVESTMENT_INCOME,
  fee: "fees",
  transfer: TRANSFER,
};

/** Common Plaid, Monarch and bank category words, mapped to starter categories. */
const BANK_WORDS: [RegExp, string][] = [
  [
    /credit card payment|^transfers?$|account transfer|balance adjust/i,
    "transfer",
  ],
  [/paycheck|payroll|salary|wages|^income$|interest/i, "income"],
  // Plaid has one label for each of these pairs, so the likelier one is used.
  [/^rent and utilities$/i, "utilities"],
  [/grocer|supermarket/i, "groceries"],
  [/restaurant|dining|coffee|fast food|food (&|and) drink|^bars?\b/i, "dining"],
  [/rent\b|mortgage|housing|home improvement/i, "housing"],
  [/utilit|electric|internet|phone|water|bills/i, "utilities"],
  [/gas\b|fuel|transit|transport|taxi|ride ?share|parking|auto/i, "transport"],
  [/travel|vacation|hotel|flight|airline|airfare/i, "travel"],
  [/subscription|streaming/i, "subscriptions"],
  [
    /health|medical|dentist|doctor|pharmacy|fitness|gym|personal care/i,
    "health",
  ],
  [/entertainment|recreation|movies|music|events/i, "entertainment"],
  [/shopping|merchandise|clothing|electronics/i, "shopping"],
  [/gift|donation|charity/i, "gifts"],
  [/fee|charge/i, "fees"],
  [/general services|government|^other$/i, "other"],
];

/**
 * Stores that Plaid files under "food and drink" along with restaurants. Only
 * chains and the word "supermarket": plenty of bars are called a market.
 */
const GROCERY_STORES =
  /\b(supermarket|target|walmart|costco|sam['’]?s club|shop ?rite|lidl|aldi|jewel[- ]osco|mariano['’]?s|trader joe|whole foods|wegmans|publix|kroger|safeway|albertsons|vons|ralphs|meijer|hy-?vee|h-e-b|h mart|sprouts farmers|stop (&|and) shop|food lion|harris teeter|winn-dixie|(the )?fresh market|instacart)\b/i;

const isGroceryRun = (t: Classifiable) =>
  /^food (&|and) drink$/i.test(labelWords(t.bankCategory)) &&
  GROCERY_STORES.test(t.merchant || t.description);

export function fromBankCategory(
  bankCategory: string | null,
  categories: { id: string; name: string }[],
): string | null {
  const text = labelWords(bankCategory);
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
  if (t.investment) {
    const id = INVESTMENT_CATEGORY[investmentKind(t)];
    return {
      // Trades must never count as spending, even with a category missing.
      categoryId: categories.some((c) => c.id === id)
        ? id
        : INVESTMENT_ACTIVITY,
      categorySource: "investment",
      ruleId: null,
      reviewReason: null,
    };
  }
  if (isPersonalPayment(t))
    return {
      categoryId: PERSONAL_PAYMENTS,
      categorySource: "personal",
      ruleId: null,
      reviewReason: "personal_payment",
    };
  if (isCashWithdrawal(t) && categories.some((c) => c.id === ATM))
    return {
      categoryId: ATM,
      categorySource: "bank",
      ruleId: null,
      reviewReason: null,
    };
  if (t.ownTransfer)
    return {
      categoryId: TRANSFER,
      categorySource: "transfer",
      ruleId: null,
      reviewReason: null,
    };
  const label = fromBankCategory(t.bankCategory, categories);
  const bank =
    label === "dining" &&
    isGroceryRun(t) &&
    categories.some((c) => c.id === "groceries")
      ? "groceries"
      : label;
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
