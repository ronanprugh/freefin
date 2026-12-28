import {
  positionsOn,
  valueOf,
  type Holding,
  type Prices,
  type Trade,
} from "./holdings";

const securities = [
  { id: "fund", ticker: "FUND", cash: false },
  { id: "old", ticker: null, cash: false },
  { id: "usd", ticker: null, cash: true },
];
const trade = (date: string, type: string, more: Partial<Trade>): Trade => ({
  date,
  type,
  subtype: type,
  name: "",
  security: null,
  quantity: null,
  price: null,
  cents: 0,
  ...more,
});
// Ten shares at $20, and $50 in cash.
const known = { day: "2026-12-28", cents: 25_000 };
const holdings: Holding[] = [
  { security: "fund", quantity: 10, price: 20, cents: 20_000 },
  { security: "usd", quantity: 50, price: 1, cents: 5_000 },
];
const market = (
  closes: Record<string, number>,
  splits: Prices["splits"] = [],
) =>
  new Map([
    [
      "FUND",
      {
        closes: Object.entries(closes).map(([day, price]) => ({ day, price })),
        splits,
      },
    ],
  ]);
const worth = (
  days: string[],
  trades: Trade[],
  prices: Map<string, Prices>,
) => {
  const positions = positionsOn(days, known, securities, holdings, trades);
  return (
    positions &&
    valueOf(positions, securities, holdings, trades, prices, known.day)?.map(
      (v) => v.cents,
    )
  );
};
const buy = trade("2026-11-15", "buy", {
  security: "fund",
  quantity: 4,
  price: 15,
  cents: -6_000,
});
const deposit = trade("2026-11-10", "cash", { cents: 11_000 });

it("values the shares held then at the price then", () => {
  const prices = market({
    "2026-10-30": 10,
    "2026-11-30": 16,
    "2026-12-28": 20,
  });
  // November 1 is a Sunday, so it uses Friday's price.
  expect(worth(["2026-11-01", "2026-12-01"], [deposit, buy], prices)).toEqual([
    6 * 1_000 + 0,
    10 * 1_600 + 5_000,
  ]);
});

it("remembers what was sold since", () => {
  const sold = trade("2026-12-05", "sell", {
    security: "old",
    quantity: -3,
    price: 10,
    cents: 3_000,
  });
  const prices = market({ "2026-11-30": 16, "2026-12-28": 20 });
  // No market price for it, so it uses the one it sold at.
  expect(worth(["2026-12-01"], [sold], prices)).toEqual([
    16_000 + 3_000 + 2_000,
  ]);
});

it("treats idle cash moving into its fund as cash", () => {
  const sweep = trade("2026-12-05", "buy", {
    security: "usd",
    quantity: 30,
    cents: -3_000,
  });
  const prices = market({ "2026-11-30": 20, "2026-12-28": 20 });
  expect(worth(["2026-12-01"], [sweep], prices)).toEqual([25_000]);
});

it("handles a split whether or not the bank lists it", () => {
  // Closes are already adjusted, so the old price reads as half.
  const prices = market({ "2026-11-30": 10, "2026-12-28": 20 }, [
    { day: "2026-12-10", ratio: 2 },
  ]);
  expect(worth(["2026-12-01"], [], prices)).toEqual([15_000]);
  const split = trade("2026-12-10", "transfer", {
    subtype: "split",
    security: "fund",
    quantity: 5,
  });
  expect(worth(["2026-12-01"], [split], prices)).toEqual([15_000]);
});

it("ignores a ticker that belongs to something else", () => {
  const prices = market({ "2026-11-30": 500, "2026-12-28": 510 });
  expect(worth(["2026-12-01"], [buy], prices)).toEqual([10 * 1_500 + 5_000]);
});

it("gives up when the trades don't explain the shares", () => {
  const prices = market({ "2026-12-28": 20 });
  expect(worth(["2026-11-01"], [{ ...buy, quantity: 12 }], prices)).toBeNull();
  expect(
    worth(["2026-11-01"], [{ ...buy, quantity: null }], prices),
  ).toBeNull();
});
