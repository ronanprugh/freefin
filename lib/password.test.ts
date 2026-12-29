import { hashPassword, verifyPassword } from "./password";

it("accepts only the right password", async () => {
  const stored = await hashPassword("a long test phrase");
  expect(stored).not.toContain("$");
  expect(await verifyPassword("a long test phrase", stored)).toBe(true);
  expect(await verifyPassword("a long test phrasf", stored)).toBe(false);
  expect(await verifyPassword("", "")).toBe(false);
  expect(await verifyPassword("x", "scrypt:1:1:1:aa:bb")).toBe(false);
}, 30_000);
