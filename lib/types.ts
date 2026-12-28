export type CategoryKind = "expense" | "income" | "transfer";
export type AccountKind = "bank" | "investment";
/** "system" follows the device. */
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export type PlaidEnvironment = "production" | "sandbox";
/** Why a linked bank isn't syncing. */
export type BankProblem = "sign-in" | "keys" | "waiting" | "error";
export type CategorySource =
  | "manual"
  | "personal"
  | "rule"
  /** Activity inside an investment account. */
  | "investment"
  /** Matched with the other side in another of the owner's accounts. */
  | "transfer"
  | "bank"
  | "none";
/** Sources nobody chose, which may be worked out again after an upload. */
export const GUESSES: CategorySource[] = [
  "investment",
  "transfer",
  "bank",
  "none",
];
export type TxnStatus = "posted" | "pending";
export type ReviewReason =
  "personal_payment" | "changed" | "missing" | "uncategorized";

export const PERSONAL_PAYMENTS = "personal-payments";
export const UNCATEGORIZED = "uncategorized";
export const TRANSFER = "transfer";
export const ATM = "atm";
export const INVESTMENT_ACTIVITY = "investment-activity";
export const INVESTMENT_INCOME = "investment-income";

export interface ColumnMapping {
  date: string;
  description: string;
  /** Either `amount`, or `moneyOut` and/or `moneyIn`. */
  amount: string | null;
  moneyOut: string | null;
  moneyIn: string | null;
  /** True when a purchase appears as a positive number in `amount`. */
  spendingIsPositive: boolean;
  merchant: string | null;
  category: string | null;
  externalId: string | null;
  status: string | null;
  account: string | null;
}

/** One readable CSV row, in the app's own terms. */
export interface IncomingRow {
  account: string;
  externalId: string | null;
  date: string;
  amountCents: number;
  description: string;
  merchant: string | null;
  bankCategory: string | null;
  status: TxnStatus;
  /** The ID this transaction had while it was pending, if the bank says. */
  pendingId?: string | null;
}

export interface SplitPart {
  categoryId: string;
  amountCents: number;
}

export interface PreviousState {
  account: string;
  date: string;
  amountCents: number;
  label: string;
  categoryId: string;
  categorySource: CategorySource;
  splits: SplitPart[];
}

export interface RuleConditions {
  text?: string;
  merchantKey?: string;
  /** Compared with the size of the amount, ignoring direction. */
  minCents?: number;
  maxCents?: number;
  direction?: "out" | "in";
  accountId?: string;
}

/** Everything a classification edit can change, as it was before. */
export interface ClassificationSnapshot {
  id: string;
  categoryId: string;
  categorySource: CategorySource;
  ruleId: string | null;
  reviewReason: ReviewReason | null;
  previous: PreviousState | null;
  note: string | null;
  splits: SplitPart[];
}

export interface UndoPayload {
  transactions: ClassificationSnapshot[];
  createdRuleId?: string;
  merchantName?: { merchantKey: string; name: string | null };
}
