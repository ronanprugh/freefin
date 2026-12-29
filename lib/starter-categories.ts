import type { CategoryKind } from "@/lib/types";

/** What a new user begins with. The migrations gave the owner the same ones. */
// prettier-ignore
const LIST: [id: string, name: string, kind: CategoryKind, sort: number, system: boolean][] = [
  ["housing", "Housing", "expense", 10, false],
  ["utilities", "Utilities", "expense", 20, false],
  ["groceries", "Groceries", "expense", 30, false],
  ["dining", "Dining and bars", "expense", 40, false],
  ["transport", "Transport", "expense", 50, false],
  ["shopping", "Shopping", "expense", 60, false],
  ["entertainment", "Entertainment", "expense", 70, false],
  ["subscriptions", "Subscriptions", "expense", 80, false],
  ["health", "Health and fitness", "expense", 90, false],
  ["travel", "Travel", "expense", 100, false],
  ["gifts", "Gifts and donations", "expense", 110, false],
  ["atm", "ATM withdrawals", "expense", 115, false],
  ["fees", "Fees", "expense", 120, false],
  ["other", "Other", "expense", 130, false],
  ["income", "Income", "income", 200, false],
  ["transfer", "Transfer", "transfer", 210, true],
  ["investment-activity", "Investment activity", "transfer", 212, true],
  ["investment-income", "Investment income", "transfer", 214, true],
  ["reimbursed", "Reimbursed", "transfer", 220, false],
  ["personal-payments", "Personal payments", "expense", 300, true],
  ["uncategorized", "Uncategorized", "expense", 310, true],
];
export const STARTER_CATEGORIES = LIST.map(
  ([id, name, kind, sort, system]) => ({
    id,
    name,
    kind,
    sort,
    system,
  }),
);
