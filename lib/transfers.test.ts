import { ownTransfers, type TransferLeg } from "./transfers";

const leg = (id: string, over: Partial<TransferLeg>): TransferLeg => ({
  id,
  accountId: "checking",
  investment: false,
  date: "2026-12-10",
  amountCents: -20000,
  description: "x",
  merchant: null,
  bankCategory: "TRANSFER_OUT",
  ...over,
});
const into = (id: string, over: Partial<TransferLeg> = {}) =>
  leg(id, {
    accountId: "savings",
    amountCents: 20000,
    bankCategory: "TRANSFER_IN",
    ...over,
  });
const found = (...legs: TransferLeg[]) => [...ownTransfers(legs)].sort();

it("pairs equal and opposite transfers between two accounts", () => {
  expect(found(leg("a", {}), into("b", { date: "2026-12-14" }))).toEqual([
    "a",
    "b",
  ]);
  expect(
    found(
      leg("a", { bankCategory: "LOAN_PAYMENTS" }),
      into("b", { accountId: "card", bankCategory: "LOAN_PAYMENTS" }),
    ),
  ).toEqual(["a", "b"]);
});

it.each([
  ["another amount", { amountCents: 20001 }],
  ["the same account", { accountId: "checking" }],
  ["six days apart", { date: "2026-12-16" }],
  ["a paycheck", { bankCategory: "INCOME" }],
  ["a refund", { bankCategory: "GENERAL_MERCHANDISE" }],
  [
    "an ATM withdrawal",
    { amountCents: 20000, description: "x" },
    "ATM WITHDRAWAL 12",
  ],
  ["a Zelle payment", { description: "Zelle from Sam" }],
])("doesn't pair with %s", (_, over, out = "x") =>
  expect(found(leg("a", { description: out }), into("b", over))).toEqual([]),
);

it("uses each transaction once, nearest first", () => {
  expect(
    found(
      leg("a", {}),
      into("far", { date: "2026-12-13" }),
      into("near", { date: "2026-12-11" }),
    ),
  ).toEqual(["a", "near"]);
});

it("recognizes investment withdrawals that the bank calls income", () => {
  const invest = { accountId: "broker", investment: true };
  expect(
    found(
      leg("a", { ...invest, bankCategory: "withdrawal" }),
      into("b", { bankCategory: "INCOME" }),
    ),
  ).toEqual(["a", "b"]);
  expect(
    found(leg("a", { ...invest, bankCategory: "buy" }), into("b")),
  ).toEqual([]);
});

describe("one side that names another account", () => {
  const accounts = [
    { id: "checking", name: "Checking", mask: "1111" },
    { id: "ira", name: "Robo IRA", mask: "2222" },
    { id: "trip", name: "Travel", mask: null },
  ];
  const alone = (description: string, over: Partial<TransferLeg> = {}) =>
    ownTransfers([leg("a", { description, ...over })], accounts).size;

  it.each(["Withdrawal to IRA - 2222", "To Robo IRA", "Transfer from ...2222"])(
    "is a transfer: %s",
    (text) => expect(alone(text)).toBe(1),
  );
  it.each([
    "Withdrawal to IRA - 3333",
    "Withdrawal to IRA - 12222",
    "To checking 1111",
    "CHECK # 2222",
    "To Travel Agency",
    "Zelle payment to Sam 2222",
  ])("isn't: %s", (text) => expect(alone(text)).toBe(0));
  it("isn't when the bank calls it something else", () =>
    expect(alone("Trip to 2222", { bankCategory: "TRAVEL" })).toBe(0));
});
