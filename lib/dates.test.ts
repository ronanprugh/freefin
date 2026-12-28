import { monthBefore } from "./dates";

it("steps back a month without skipping short ones", () => {
  expect(monthBefore("2026-12-28")).toBe("2026-11-28");
  expect(monthBefore("2027-01-05")).toBe("2026-12-05");
  expect(monthBefore("2027-03-31")).toBe("2027-02-28");
});
