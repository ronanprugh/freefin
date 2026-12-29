import { amountMarks, amountTicks, dayMarks, dayTicks } from "./chart-axis";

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

it("labels months, with each year where it first shows", () => {
  expect(
    dayTicks("2026-10-05", "2027-02-10").map((t) => [t.label, t.year]),
  ).toEqual([
    ["Nov", "2026"],
    ["Dec", undefined],
    ["Jan", "2027"],
    ["Feb", undefined],
  ]);
  // January isn't one of these.
  expect(dayTicks("2025-08-01", "2026-12-28").map((t) => t.year)).toEqual([
    "2025",
    undefined,
    "2026",
    undefined,
    undefined,
    undefined,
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

it("marks round amounts between the labels", () => {
  expect(amountMarks([0, 50_000])).toEqual([10_000, 20_000, 30_000, 40_000]);
  expect(amountMarks([0, 20_000])).toEqual([5_000, 10_000, 15_000]);
  expect(amountMarks([0, 25_000])).toEqual([5_000, 10_000, 15_000, 20_000]);
  expect(amountMarks([-100, 0, 100])).toHaveLength(8);
});

it("marks the months or days that have no label", () => {
  const marks = (from: string, to: string) =>
    dayMarks(from, to, dayTicks(from, to));
  expect(marks("2025-11-15", "2026-08-02")).toEqual([
    "2026-01-01",
    "2026-03-01",
    "2026-05-01",
    "2026-07-01",
  ]);
  expect(marks("2026-12-20", "2026-12-28")).toEqual([
    "2026-12-21",
    "2026-12-23",
    "2026-12-25",
    "2026-12-27",
  ]);
});
