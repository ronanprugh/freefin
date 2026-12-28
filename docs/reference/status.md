# Status

Version 1 is built: sign-in, uploads, rules, Review, transactions, spending,
export, categories, investments and bank sync through each user's own Plaid keys.

**Next**

- Account balances on the Investments page, typed in by hand
- Budgets
- Recurring charges

**Known limits**

- Undo doesn't reach past an upload, a category merge, or a change to an
  existing rule.
- Possible changes are only looked for within five days.
- Repeated bad sign-ins lock everyone out for 15 minutes. Open sessions still work.
- Bank sync hasn't been tried with a real bank yet, only a stand-in for Plaid.
- Accounts opened later at a linked bank aren't offered.
- Money is assumed to be US dollars.
