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
