import {
  classify,
  fromBankCategory,
  hasCondition,
  ruleMatches,
} from "./classify";
import { merchantKey } from "./merchant";

const categories = [
  "dining",
  "transfer",
  "shopping",
  "uncategorized",
  "personal-payments",
].map((id) => ({ id, name: id }));
const txn = (description: string, over = {}) => ({
  accountId: "a",
  amountCents: -1200,
  description,
  merchant: null,
  merchantKey: merchantKey(description),
  bankCategory: null,
  ...over,
});
const rule = (conditions: object, categoryId = "dining", enabled = true) => ({
  id: categoryId,
  enabled,
  conditions,
  categoryId,
});

it.each(["VENMO PAYMENT 123", "Zelle to Sam", "ZELLE* SAM"])(
  "asks about %s unless a rule fits",
  (d) => {
    const t = txn(d, { bankCategory: "Transfer" });
    expect(classify(t, [rule({ direction: "out" })], categories)).toEqual({
      categoryId: "dining",
      categorySource: "rule",
      ruleId: "dining",
      reviewReason: null,
    });
    expect(classify(t, [rule({ direction: "in" })], categories)).toEqual({
      categoryId: "personal-payments",
      categorySource: "personal",
      ruleId: null,
      reviewReason: "personal_payment",
    });
  },
);

it("uses the first enabled rule, then the bank, then asks", () => {
  const t = txn("TACOS", { bankCategory: "Shopping" });
  expect(
    classify(
      t,
      [rule({ text: "tac" }, "shopping", false), rule({ text: "TAC" })],
      categories,
    ).categoryId,
  ).toBe("dining");
  expect(classify(t, [], categories)).toMatchObject({
    categoryId: "shopping",
    categorySource: "bank",
  });
  expect(classify(txn("TACOS"), [], categories).reviewReason).toBe(
    "uncategorized",
  );
});

it("matches on amount size, direction and account together", () => {
  const c = {
    minCents: 1000,
    maxCents: 1200,
    direction: "out" as const,
    accountId: "a",
  };
  expect(ruleMatches(c, txn("X"))).toBe(true);
  expect(ruleMatches(c, txn("X", { amountCents: 1200 }))).toBe(false);
  expect(ruleMatches(c, txn("X", { amountCents: -1201 }))).toBe(false);
  expect(ruleMatches(c, txn("X", { accountId: "b" }))).toBe(false);
});

it("refuses a rule with no conditions", () => {
  expect(hasCondition({ text: " " })).toBe(false);
  expect(hasCondition({ minCents: 0 })).toBe(true);
});

it("reads common bank labels", () => {
  expect(fromBankCategory("Restaurants & Bars", categories)).toBe("dining");
  expect(fromBankCategory("Credit Card Payment", categories)).toBe("transfer");
  expect(fromBankCategory("Uncategorized", categories)).toBeNull();
});

it("groups one merchant's charges", () => {
  const key = merchantKey("SQ *CORNER COFFEE #123 12/04");
  expect(key).toBe(merchantKey("Corner Coffee 99887"));
  expect(merchantKey("12345")).toBe("12345");
});

const starter = [
  "transfer",
  "fees",
  "utilities",
  "housing",
  "dining",
  "health",
  "other",
  "investment-activity",
  "investment-income",
].map((id) => ({ id, name: `Name of ${id}` }));

it.each([
  ["FOOD_AND_DRINK", "dining"],
  ["RENT_AND_UTILITIES", "utilities"],
  ["HOME_IMPROVEMENT", "housing"],
  ["PERSONAL_CARE", "health"],
  ["GENERAL_SERVICES", "other"],
  ["GOVERNMENT_AND_NON_PROFIT", "other"],
  // Could be to a person or a lender, so only a matched pair is sorted.
  ["TRANSFER_OUT", null],
  ["LOAN_PAYMENTS", null],
])("reads the Plaid label %s", (label, id) =>
  expect(fromBankCategory(label, starter)).toBe(id),
);

it.each([
  ["buy", -100, "investment-activity"],
  ["sell", 100, "investment-activity"],
  ["dividend reinvestment", -100, "investment-activity"],
  ["dividend", 100, "investment-income"],
  ["interest", 100, "investment-income"],
  ["miscellaneous fee", -100, "fees"],
  ["deposit", 100, "transfer"],
  ["withdrawal", -100, "transfer"],
  ["something new", -100, "investment-activity"],
])("sorts %s in an investment account", (bankCategory, amountCents, id) =>
  expect(
    classify(
      txn("VENMO ETF", { bankCategory, amountCents, investment: true }),
      [],
      starter,
    ),
  ).toMatchObject({
    categoryId: id,
    categorySource: "investment",
    reviewReason: null,
  }),
);

it("lets a rule beat the automatic investment and transfer sorting", () => {
  for (const over of [{ investment: true }, { ownTransfer: true }])
    expect(
      classify(txn("THING", over), [rule({ text: "thing" })], starter),
    ).toMatchObject({ categoryId: "dining", categorySource: "rule" });
  expect(
    classify(txn("THING", { ownTransfer: true }), [], starter),
  ).toMatchObject({ categoryId: "transfer", categorySource: "transfer" });
});

it.each([
  ["ATM WITHDRAWAL 0012 MAIN ST", -6000, "atm"],
  ["NON-CHASE ATM WITHDRAW 0012", -6200, "atm"],
  ["NON-CHASE ATM FEE-WITH", -300, "fees"],
  ["ATM WITHDRAWAL FEE", -300, "fees"],
  ["ATM WITHDRAWAL REVERSED", 6000, "uncategorized"],
])("sorts cash: %s", (description, amountCents, id) => {
  const bankCategory = id === "fees" ? "BANK_FEES" : "TRANSFER_OUT";
  expect(
    classify(
      txn(description, { amountCents, bankCategory }),
      [],
      [...starter, { id: "atm", name: "ATM withdrawals" }],
    ).categoryId,
  ).toBe(id);
});

it.each([
  ["TARGET 00012 ANYTOWN", "FOOD_AND_DRINK", "groceries"],
  ["Trader Joe’s", "FOOD_AND_DRINK", "groceries"],
  ["CORNER SUPERMARKET", "Food & Drink", "groceries"],
  ["ON TARGET TACOS", "Restaurants", "dining"],
  ["MARKET STREET BAR", "FOOD_AND_DRINK", "dining"],
  ["ALDINE GRILL", "FOOD_AND_DRINK", "dining"],
  ["TARGET 00012 ANYTOWN", "GENERAL_MERCHANDISE", "shopping"],
])("separates groceries from dining: %s (%s)", (text, bankCategory, id) => {
  const list = [
    ...starter,
    { id: "groceries", name: "Groceries" },
    { id: "shopping", name: "Shopping" },
  ];
  expect(classify(txn(text, { bankCategory }), [], list).categoryId).toBe(id);
  expect(
    classify(txn(text, { bankCategory }), [rule({ text })], list),
  ).toMatchObject({ categoryId: "dining", categorySource: "rule" });
});
