import { builtInLogo } from "./bank-logos";

it("only answers for banks it knows", () => {
  expect(builtInLogo("Chase")).toContain("<svg");
  expect(builtInLogo("JPMorgan Chase Bank")).toContain("<svg");
  expect(builtInLogo("Sample Bank")).toBeNull();
  expect(builtInLogo("Purchase Credit Union")).toBeNull();
});
