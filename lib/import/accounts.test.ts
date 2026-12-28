import { findAccount } from "./accounts";

const list = [
  { name: "checking", nickname: null, synced: false },
  { name: "Checking", nickname: "Bills", synced: true },
  { name: "Savings", nickname: "Rainy day", synced: false },
];

it.each([
  ["Checking", list[1]],
  ["checking", list[0]],
  ["bills", list[1]],
  [" Rainy Day ", list[2]],
  ["SAVINGS", list[2]],
  ["Card", undefined],
])("finds the account that %s means", (text, found) =>
  expect(findAccount(list, text)).toBe(found),
);
