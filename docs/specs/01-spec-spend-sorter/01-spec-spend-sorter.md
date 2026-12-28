# 01-spec-spend-sorter.md

## Introduction/Overview

Spend Sorter is a private, single-user budgeting web app. It shows where money
goes each month, like Rocket Money, but puts correcting categories first. The
owner uploads bank CSV files; the app sorts transactions with the owner's
rules, remembers every correction, and asks about anything it cannot safely
decide.

The primary goal is that **a correction is made once and survives every later
upload, unless the bank changes the transaction itself.**

## Goals

- Re-uploading the same file changes nothing: 0 new, 0 changed.
- An unchanged transaction keeps its category, split, note and review state.
- A changed transaction always loses its classification and returns to Review.
- Every new Venmo or Zelle transaction prompts the owner, unless a rule fits.
- Any classification can be corrected in at most three taps from a list.

## User Stories

- **As the owner**, I want to upload overlapping CSV files so that I never have
  to work out which rows are new.
- **As the owner**, I want my corrections kept so that I don't redo work.
- **As the owner**, I want a changed transaction reset so that an old category
  is never silently applied to a different charge.
- **As the owner**, I want to be asked about each Venmo and Zelle payment
  because the merchant name never says what it was for.
- **As the owner**, I want to turn a correction into a rule so that the next
  upload is sorted for me.
- **As the owner**, I want one screen showing the month's spending so that I
  can see where I stand.

## Demoable Units of Work

### Unit 1: Private app with login and database

**Purpose:** a deployable shell that nobody but the owner can open.

**Functional Requirements:**

- The system shall require a username and password for every page, action and
  export.
- The system shall store only a scrypt hash of each password, and only
  a SHA-256 hash of each session token.
- The system shall refuse sign-in after 5 failures from one address, or 30
  overall, within 15 minutes.
- The system shall refuse to serve production traffic with no password set.
- The system shall link all data to a user, and show and change only the
  signed-in user's.
- The user shall be able to change the username and password, which signs out other devices.
- The system shall limit a temporary password to choosing a new one.
- The system shall run locally with no database setup.

**Proof Artifacts:**

- Test: password hashing and verification pass
- URL: `/` without a session redirects to `/login`

### Unit 2: CSV upload with change detection

**Purpose:** get transactions in without duplicates or lost corrections.

**Functional Requirements:**

- The user shall match CSV columns to fields; the system shall guess the match
  and remember it for files with the same header.
- The system shall support one signed amount column or separate money-out and
  money-in columns, and either sign convention.
- The system shall send only mapped fields to the server.
- The system shall show counts of new, changed, unchanged and missing before
  saving, and shall save nothing until the user confirms.
- The system shall list rows it could not read. While any exist, it shall not
  flag other transactions as missing.
- The system shall match rows as set out in **Matching rules** below.
- The system shall apply an upload completely or not at all.

**Matching rules**

| Situation                                                              | Result                                               |
| ---------------------------------------------------------------------- | ---------------------------------------------------- |
| Same transaction ID, or same account + date + amount + text            | Unchanged                                            |
| Same, but only date or pending status differs                          | Details refreshed, classification kept               |
| Same ID, different amount, merchant or account                         | **Changed**                                          |
| No shared ID; within 5 days; exactly one of amount or merchant differs | **Possible change**: user confirms same or different |
| In the app, inside the file's dates for that account, not in the file  | **Missing**: flagged, never deleted                  |
| Anything else in the file                                              | New                                                  |

Two identical rows are two transactions: they are counted, not merged.

**On change:** category, rule link and split are cleared; the note is kept;
rules run again; the item goes to Review with old and new values, and the owner
can restore the old category.

**Proof Artifacts:**

- Test: `plan.test.ts` covers every row of the table
- Demo: upload `samples/1-first-upload.csv`, then `samples/2-later-upload.csv`

### Unit 3: Classification, rules and Review

**Purpose:** correct categories quickly and permanently.

**Functional Requirements:**

- The system shall choose a category in this order: owner's manual choice,
  first matching rule, investment account activity, Personal payments
  detection, transfer between own accounts, bank category, Uncategorized.
- The user shall change one transaction, many selected ones, or all from a
  merchant, or create a rule from a correction.
- Rules shall match on text, merchant, amount range, direction and account, and
  shall show how many transactions they will change before saving.
- The user shall reorder, turn off, edit and delete rules; the system shall
  then re-sort everything not set manually.
- The user shall split a transaction; parts shall add up exactly to the total.
- The user shall rename a merchant; future uploads shall use the new name.
- The user shall undo the last changes, newest first, until the next upload, category merge or edit to an existing rule.
- The system shall place every Venmo or Zelle transaction that no rule fits in
  Personal payments and Review. Bulk and merchant-wide edits shall skip it until
  the owner has classified it individually.
- Personal payments and unsorted transactions dated over a month ago shall leave
  Review and show as Uncategorized.
- Review shall contain personal payments, changed, missing and uncategorized
  items, each with its reason.

**Proof Artifacts:**

- Test: `classify.test.ts` proves only a matching rule can skip a Venmo prompt
- Screenshot: Review shows old and new values for a changed transaction

### Unit 4: Spending

**Purpose:** answer "where did my money go this month?"

**Functional Requirements:**

- The system shall show month spending, the difference from the same point last
  month, income, categories, top merchants and a six-month trend.
- Transfers and reimbursed items shall count as neither spending nor income.
- Refunds shall reduce spending in their category.
- An unclassified transaction shall count as spending if money went out, and
  shall not count at all if money came in.
- Trades in investment accounts shall never count as spending. The month shall
  show money moved into investments, and investment income apart from income.
- Splits shall count under their own categories.
- Selecting a category shall open its transactions for that month.

**Proof Artifacts:**

- Test: `spending.test.ts` passes for each rule above
- Screenshot: Spending on desktop and phone widths

### Unit 5: Data ownership

**Functional Requirements:**

- The user shall export corrected transactions as CSV.
- The user shall create, rename and merge categories.
- The user shall delete all financial data after typing a confirmation.

**Proof Artifacts:**

- Test: exported text cannot run as a spreadsheet formula

## Non-Goals (Out of Scope)

1. **Automatic bank feeds or a daily job**: uploads are manual for now.
2. **Budgets and recurring charges**: next version.
3. **Moving money, cancelling subscriptions, bill negotiation**: never planned.
4. **Investments, net worth and credit scores.**
5. **More than one user.**
6. **Currencies other than US dollars.**

## Design Considerations

Mobile first, touch targets at least 44px, light and dark themes. Spending is
the home screen. Amounts use tabular figures. Meaning is never carried by color
alone. Bars are labelled directly.

## Repository Standards

- Same stack and gates as the owner's other apps: Next.js App Router, strict
  TypeScript with no `any`, Tailwind v4, Drizzle, pnpm, Vitest, Prettier.
- Tests sit beside the code. Conventional Commits.
- **Reference documentation:** `docs/reference/status.md`, `decisions.md` and
  `architecture.md` describe what is true now.

## Technical Considerations

- **Money** is integer cents; negative means money out. Never floats.
- **Pure core:** import planning, classification and spending are functions
  with no database or framework imports.
- **Database:** Neon Postgres in production, embedded PGlite locally. Uploads
  run in one database transaction, so the driver must support them.
- **Preview then commit:** the server recomputes the plan on commit and rejects
  it if anything changed since the preview.
- **Server actions** are public endpoints, so each one checks the session and
  validates its input.

## Security Considerations

- The repository is public. CSV files, `.env` files and local databases are
  git-ignored; only made-up samples are committed.
- Bank logins and full account numbers are never requested. Unmapped columns
  never leave the browser.
- No analytics and no third-party requests at run time.
- Pages are marked `noindex` and cannot be framed.

## Success Metrics

1. **Idempotence**: re-uploading a file gives 0 new and 0 changed.
2. **Retention**: 100% of unchanged transactions keep their classification.
3. **Prompting**: 100% of new Venmo and Zelle transactions that no rule
   fits reach Review.

## Assumptions

The owner asked for assumptions rather than questions. Each can be changed.

1. "Changed" means amount, merchant or account. Date and pending status alone
   do not count.
2. The CSV source is unknown, so any header is supported through mapping.
3. A missing transaction still counts as spending until the owner removes it.
4. The owner may leave a payment as "Personal payments"; that counts as an
   answer.
5. "Today" uses US Central time unless `APP_TIMEZONE` is set.

## Open Questions

1. Which bank or service will the CSV come from? A saved match can be added.
2. Should Cash App, PayPal and Apple Cash also prompt every time?
