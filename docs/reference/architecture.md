# Architecture

```
app/(app)/        screens, behind the session check in layout.tsx
app/actions.ts    every write: session, validation, work, refresh
app/api/mcp/        the MCP server: lib/api's actions as tools
app/api/v1/         the API: key, then one action from lib/api
app/export/       CSV download
components/       interface
lib/import/       csv.ts reads files, plan.ts compares them with what's stored
lib/classify.ts   chooses a category
lib/spending.ts   decides what counts as spending or income
lib/recurring.ts  finds charges that repeat monthly or yearly
lib/budget.ts     compares a month with its targets, and works out the pace
lib/income.ts     groups income by kind and payer, using spending.ts to count it
lib/net-worth.ts  adds up balances by day
lib/import/plaid.ts  turns Plaid's rows into upload rows
lib/server/       database work and sessions
db/               schema, migrations, connection
```

## An upload

1. The browser reads the file and matches columns. Only matched fields leave it.
2. `previewImport` runs `planImport` and returns counts plus a digest.
3. `commitImport` takes a lock, plans again and compares digests. A difference
   means something changed, so it stops. Otherwise it writes everything in one
   transaction.

## A bank sync

`/api/sync` runs daily (`vercel.json`) and calls `syncLink` for every linked bank.
Settings calls it for one. It reads recent transactions from Plaid and hands them
to `commitImport` with no digest, since nobody previews them. Matching, rules and
Review then work as they do for a file.

- `lib/server/plaid.ts` is the only code that talks to Plaid.
- `lib/server/prices.ts` reads past share prices, and `lib/holdings.ts` turns them into
  past account values.
- `lib/server/secrets.ts` encrypts the user's Plaid secret and each bank's access
  token. The user's id is part of the encryption, so a copied value won't open.
- The daily sync looks back 30 days from the last one. For a week after accounts are
  chosen it goes back to the start date, because Plaid sends old history late.
- New accounts start as far back as Plaid goes, about two years. Sync now asks how far
  back to read. It always reaches the last sync, and only all time goes past an
  account's start date, which it then moves back.
- To try it locally without Plaid, point `PLAID_URL` at a stand-in.

## Where a category comes from

`transactions.category_source`:

| Value        | Meaning                               | Redone when rules change |
| ------------ | ------------------------------------- | ------------------------ |
| `manual`     | The owner chose it                    | No                       |
| `personal`   | Venmo or Zelle, waiting for an answer | Yes                      |
| `investment` | Activity in an investment account     | Yes                      |
| `transfer`   | Its other side is in another account  | Yes                      |
| `rule`       | A rule                                | Yes                      |
| `bank`       | The bank's label                      | Yes                      |
| `none`       | Nothing fits                          | Yes                      |

`review_reason` says why something is in Review. `previous` holds what a changed
transaction looked like before.

## Undo

`undo_log` is a stack of earlier states. Uploads, category merges and edits to
existing rules clear it, because older steps would no longer fit.

## Whose data

`requireUser()` returns a `Scope`: the database and the signed-in user's id.
Server functions take a `Scope`, never a bare connection, and filter with
`mine(scope, table, ...)`. `separation.test.ts` runs every change as one user
against another's ids and checks that nothing moved.
