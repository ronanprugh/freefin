import { amountTicks, dayTicks } from "./chart-axis";

it("picks round amounts that hold every value", () => {
  expect(amountTicks(1_100_000, 2_900_000)).toEqual([
    1_000_000, 1_500_000, 2_000_000, 2_500_000, 3_000_000,
  ]);
  for (const [low, high] of [
    [0, 0],
    [-20_000, -20_000],
    [-300_000, -1_000],
    [-50, 50],
    [1, 987_654_321],
  ]) {
    const ticks = amountTicks(low, high);
    expect(ticks[0]).toBeLessThanOrEqual(low);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(high);
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks.length).toBeLessThan(8);
  }
});

it("labels months, with the year at the start and each January", () => {
  expect(
    dayTicks("2026-10-05", "2027-02-10").map((t) => [t.label, t.year]),
  ).toEqual([
    ["Nov", "2026"],
    ["Dec", undefined],
    ["Jan", "2027"],
    ["Feb", undefined],
  ]);
  expect(dayTicks("2026-01-01", "2026-12-28").length).toBeLessThanOrEqual(6);
});

it("labels days when there is little history", () => {
  expect(dayTicks("2026-12-26", "2026-12-28").map((t) => t.label)).toEqual([
    "Dec 26",
    "Dec 27",
    "Dec 28",
  ]);
});
