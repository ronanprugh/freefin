import { formatTxnDate, monthBefore } from "./dates";

it("steps back a month without skipping short ones", () => {
  expect(monthBefore("2026-12-28")).toBe("2026-11-28");
  expect(monthBefore("2027-01-05")).toBe("2026-12-05");
  expect(monthBefore("2027-03-31")).toBe("2027-02-28");
});

it("shows a transaction's weekday", () => {
  expect(formatTxnDate("2026-12-28")).toBe("Dec 28, 2026 (Mon)");
  expect(formatTxnDate("2028-02-29")).toBe("Feb 29, 2028 (Tue)");
});
