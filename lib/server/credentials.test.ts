import { openEmbedded } from "@/db";
import { passwordProblem } from "@/lib/password-rules";
import { currentCredential, saveChosenPassword } from "./credentials";

it("prefers the chosen password until a new one is configured", async () => {
  const db = await openEmbedded();
  expect(await currentCredential(db, "")).toBeNull();
  const start = await currentCredential(db, "temporary:scrypt:a");
  expect(start).toMatchObject({ hash: "scrypt:a", temporary: true });

  await saveChosenPassword(db, "scrypt:chosen", "temporary:scrypt:a");
  const chosen = await currentCredential(db, "temporary:scrypt:a");
  expect(chosen).toMatchObject({ hash: "scrypt:chosen", temporary: false });
  expect(chosen?.version).not.toBe(start?.version);

  const reset = await currentCredential(db, "scrypt:b");
  expect(reset).toMatchObject({ hash: "scrypt:b", temporary: false });
}, 30_000);

it("checks new passwords", () => {
  expect(passwordProblem("changeme", "changeme")).toMatch(/at least 12/);
  expect(passwordProblem("long enough phrase", "different")).toMatch(/match/);
  expect(passwordProblem("long enough phrase", "long enough phrase")).toBe(
    null,
  );
});
