# FreeFin

A private budgeting app. Upload bank CSVs, correct a category
once, and it stays corrected.

- **Re-upload freely.** Unchanged transactions keep their categories, splits and
  notes. If the bank changes an amount, merchant or account, that transaction's
  category is cleared and it goes to Review.
- **Rules.** Match on merchant, text, amount, direction or account, and see what
  a rule fits before saving it.
- **Personal payments.** Venmo and Zelle transactions ask what they were for,
  unless one of your rules fits. Bulk edits can't skip the question.
- **Spending.** The month against last month, by category and merchant, with its
  transactions below.

Next.js, Postgres (Neon) and Drizzle, hosted on Vercel.

## Run it locally

```bash
pnpm install
pnpm dev
```

There is nothing to configure: it uses an embedded database in `.data/` and
skips sign-in. To try it, upload `samples/1-first-upload.csv`, change some
categories, then upload `samples/2-later-upload.csv`. The samples are made up.

## Run your own copy

Follow [Set up your own FreeFin](docs/setup.md). It has a prompt that lets Claude do the
work, and the same steps by hand. Each copy has its own database, so nobody else can see
what's in it.

The app won't let anyone in until `pnpm password:set` has been run. After that, change your
username or password under Settings. If you forget either, run it again.
`pnpm password:temporary` sets a short password that only opens the change-password page.
Run `vercel env run -e production -- pnpm db:migrate` whenever `db/migrations` changes.

To let someone else in, create a key under Settings, Invite people, and send it to
them. Each key signs up one person, who can't see your data. You own the database, though, so you
could see theirs. If that matters, have them run their own copy. If they forget their password,
create a reset link for them in the same place.

Other programs can use your data with a key from Settings: through the
[API](docs/reference/api.md), or as an [MCP server](docs/reference/mcp.md) for AI apps such
as Claude.

## Bank sync

Optional. Each user links their own banks with their own
[Plaid](https://dashboard.plaid.com/trial-plan) account, and new transactions
arrive every morning. The app has no Plaid keys of its own.

1. Whoever runs the server runs `pnpm sync:setup` once. It creates the key that
   encrypts bank access and the password for the daily job, then redeploys.
2. Each user opens Settings, adds their Plaid client ID and production secret, and
   links a bank.

Linked accounts only take transactions from Plaid, and other accounts only from CSV
uploads.

Keep `ENCRYPTION_KEY` for as long as banks are linked. Without it they must all be
linked again. To try Plaid's test banks, run the app locally and choose them when
adding your keys.

## Your data stays out of this repository

CSV, OFX and `.env` files and the local database are git-ignored, and CI fails
if a data file is committed outside `samples/`.

## Documentation

- [Specification](docs/specs/01-spec-freefin/01-spec-freefin.md)
- [Status](docs/reference/status.md), [decisions](docs/reference/decisions.md)
  and [architecture](docs/reference/architecture.md)
