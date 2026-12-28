import { investmentYear, securityName, type InvestTxn } from "./investments";

let n = 0;
const t = (
  date: string,
  amountCents: number,
  description: string,
  categoryId = "investment-activity",
  over: Partial<InvestTxn> = {},
): InvestTxn => ({
  id: String(n++),
  date,
  amountCents,
  description,
  categoryId,
  account: "Broker",
  bankCategory: null,
  ...over,
});
const income = "investment-income";
const year = (list: InvestTxn[]) =>
  investmentYear(list, "2026", ["Broker", "Robo"], "2026-12");

it.each([
  ["buy - BUY ABCD", "ABCD"],
  [
    "ACORN S&P 500 ETF RD 03 27 PD 03 31 CDRT .872 DIV ON 1 SHS",
    "Acorn S&P 500 ETF",
  ],
  ["ACORN GROWTH FUND LT CAP-GAIN DIV RECORD 12 18 26", "Acorn Growth Fund"],
  [
    "ACORN MAIN STREET TRUST MID CAP INDEX FD REINVEST PRICE $ 1",
    "Acorn Mid Cap Index Fund",
  ],
  ["PINECONE CORP-NEW AVG PRICE SHOWN-DETAILS ON REQREINVEST @ 1", "Pinecone"],
  ["PINECONE COM INC UNSOLICITED WE ARE ACTING AS PRINCIPAL", "Pinecone"],
  ["Acorn Growth Fund", "Acorn Growth Fund"],
  ["cash - DIVIDEND USD", null],
])("finds the name in %s", (text, name) =>
  expect(securityName(text)).toBe(name),
);

it("adds up money moved, income and fees", () => {
  const y = year([
    t("2026-01-05", 50000, "ACH", "transfer"),
    t("2026-02-05", -20000, "ACH", "transfer"),
    t("2026-02-06", 900, "cash - DIVIDEND USD", income, { account: "Robo" }),
    t("2026-02-07", -100, "fee - FEE USD", "fees", { account: "Robo" }),
    t("2025-12-31", 99900, "ACH", "transfer"),
  ]);
  expect(y).toMatchObject({
    added: 50000,
    taken: 20000,
    income: 900,
    fees: 100,
  });
  expect(y.months).toHaveLength(12);
  expect(y.months[1]).toMatchObject({ added: 0, taken: 20000 });
  expect(y.accounts[1]).toMatchObject({ name: "Robo", income: 900, fees: 100 });
});

it("leaves reinvestments and cash sweeps out of purchases", () => {
  const y = year([
    t("2026-03-01", -50000, "ACORN GROWTH FUND UNSOLICITED"),
    t("2026-03-01", -50000, "ACORN GROWTH FUND PROSPECTUS UNDER SEPARATE MAIL"),
    t("2026-03-02", 7000, "PINECONE INC UNSOLICITED"),
    t("2026-03-02", -9000, "ACORN GROWTH FUND REINVEST PRICE $ 10"),
    t("2026-03-02", -9000, "BANK DEPOSIT SWEEP INTRA-DAY DEPOSIT"),
    t("2026-03-02", 9000, "BANK DEPOSIT SWEEP INTRA-DAY WITHDRAWAL"),
  ]);
  expect(y.bought).toEqual([{ name: "Acorn Growth Fund", cents: 100000 }]);
  expect(y.sold).toEqual([{ name: "Pinecone", cents: 7000 }]);
  expect(y.recent).toHaveLength(2);
});

it("lists each month's payments by fund and marks the reinvested ones", () => {
  const y = year([
    t("2026-12-14", 103, "ACORN GROWTH FUND ST CAP-GAIN DIV RECORD 1", income),
    t("2026-12-15", 8120, "ACORN GROWTH FUND LT CAP-GAIN DIV RECORD 1", income),
    t("2026-12-14", -103, "ACORN GROWTH FUND REINVEST PRICE $ 1"),
    // A cent is lost to rounding.
    t("2026-12-15", -8119, "ACORN GROWTH FUND REINVEST PRICE $ 1"),
    t("2026-12-18", 400, "cash - DIVIDEND USD", income, { account: "Robo" }),
    t("2026-12-18", 500, "cash - DIVIDEND USD", income, { account: "Robo" }),
    t("2026-06-30", 200, "PINECONE INC RD 06 26 DIV", income),
  ]);
  expect(y.payouts.map((m) => [m.month, m.cents])).toEqual([
    ["2026-12", 9123],
    ["2026-06", 200],
  ]);
  expect(y.payouts[0].payments).toEqual([
    {
      name: "Acorn Growth Fund",
      account: "Broker",
      cents: 8223,
      count: 2,
      first: "2026-12-14",
      last: "2026-12-15",
      reinvested: true,
    },
    expect.objectContaining({ account: "Robo", count: 2, reinvested: false }),
  ]);
  expect(y.reinvested).toBe(8223);
  expect(y.recent.map((r) => [r.what, r.cents])).toEqual([
    ["Paid", 900],
    ["Reinvested", 8120],
    ["Reinvested", 103],
    ["Paid", 200],
  ]);
});

it("uses one reinvestment for one payment only", () => {
  const y = year([
    t("2026-05-01", 500, "PINECONE INC RD 04 26", income),
    t("2026-05-01", 500, "PINECONE INC RD 04 26", income),
    t("2026-05-01", -500, "PINECONE INC REINVEST PRICE"),
  ]);
  expect(y.reinvested).toBe(500);
});

it("shows a day of automatic purchases as one line", () => {
  const y = year([
    t("2026-05-01", -500, "buy - BUY OAKX"),
    t("2026-05-01", -300, "buy - BUY ELMX"),
    t("2026-05-02", -100, "buy - BUY OAKX"),
  ]);
  expect(y.recent.map((r) => [r.name, r.cents])).toEqual([
    ["OAKX", -100],
    ["2 investments", -800],
  ]);
});
