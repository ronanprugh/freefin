# Decisions

**Unchanged keeps, changed resets.** The owner's rule. "Changed" means amount,
merchant or account. Date and pending status don't count, because nearly every
card purchase changes those when it posts.

**Uncertain matches are asked about.** Without transaction IDs, a new amount
could be a changed charge or a different one. Guessing wrong either loses a
correction or hides a purchase.

**Rules can sort personal payments.** At first every one asked, whatever the
rules said. The owner changed this after wanting a rule for a regular payment
from one person (December 2026). Payments that no rule fits still ask.

**Missing is flagged, not deleted.** A short or filtered export would otherwise
erase history.

**Review forgets questions after a month.** The owner found the backlog too
long. Unanswered payments and unsorted transactions dated over a month ago show
as Uncategorized, where bulk edits can sort them. Received payments among them
still don't count toward totals. Changed and missing ones stay in Review.

**Investment accounts are a kind of account, not a category.** Trades move money
between cash and shares, so counting them as spending doubled every deposit.
Dividends are shown apart from income, because most are reinvested. New accounts
with buys, sells or dividends start as investments, and Settings can change it.

**Investments show movement, not value.** Uploads hold transactions without
balances, share counts or prices. A payment counts as reinvested when a purchase
of the same fund for the same amount follows within three days.

**Transfers are matched, not assumed.** Plaid's TRANSFER_OUT also covers checks and
cash withdrawals, so only an equal and opposite amount in another account within
five days makes one a transfer. Venmo and Zelle are never matched.

**The theme is saved per user.** It follows them to every device, and the server
applies it, so pages don't flash. The sign-in page matches the device, because
nobody is known yet.

**The category dropdown is our own.** Safari and Firefox can't show pictures in a
built-in select. Icons are keyed by category id, so renaming keeps them.

**Grocery stores are recognized by name.** Plaid has one label for groceries and
restaurants, so known chains move to Groceries and the rest stay in Dining.

**ATM withdrawals count as spending.** Nobody can see where cash went. The bank's
own ATM charges stay in Fees.

**Unsorted money in counts as nothing.** A matured CD once made a month's spending
look far too low.

**Everything belongs to a user.** Every table of personal data has a `user_id`.
Links between those tables include it, so the database itself refuses to connect
two users' rows. Categories are per user, and starter ones share the same ids.

**Signing up takes a key from the admin.** The admin is the first user, `owner`, whom
the migrations create. Each key works once: using it and creating the user happen in one
transaction. Only a key's hash is stored, so it is shown once. A sign-up link carries the
key after `#`, which browsers don't send, so it stays out of server logs. Attempts share
the limits on wrong passwords.

**Recovery goes through the hosting account.** `APP_PASSWORD_HASH` sets the
owner's first password, and details chosen in the app replace it. Setting a new
value takes over again and clears the username, so no email service is needed. It
never applies to another user.

**The API is one list of actions.** `lib/api` holds what each takes, what it does and
whether it changes anything. The API runs them, and the MCP server offers them as
tools ([design](mcp.md)). They call the same code as the pages, as the key's user. Deleting, linking banks, Plaid
keys and sign-in are left out, because a mistake there is hard to undo. Money is dollars
there, since people and models misread cents.

**Holdings are saved at each sync, replacing the last ones.** The daily job keeps them
fresh, so opening a page never calls Plaid. A bank that doesn't share holdings doesn't
fail its sync.

**The admin resets other people's passwords with a link.** It works once, lasts a day
and replaces any earlier link. The admin never sees the new password, and the old one
works until the link is used. The owner's own account can't be reset this way.

**Temporary passwords open nothing but the change page.** The site and its code
are public, so a short or shared password must never reach transactions.

**WebSocket database driver.** Neon's HTTP driver has no interactive
transactions, and a half-saved upload is unacceptable.

**Each user brings their own Plaid account.** The app has no Plaid keys, so its
owner never pays for or answers for someone else's bank access. Claude's linked
bank accounts can't be used in scheduled tasks (checked December 2026).

**Plaid's list, not its change feed.** `/transactions/get` over recent dates looks
like an upload, so one importer serves both. `/transactions/sync` would need a
second way to apply changes, and a cursor that can get out of step.

**Synced and uploaded accounts never mix.** Each account at a linked bank gets its
own account here, filled only by Plaid. Uploads fill only the others, so a file's
rows for a synced account are left out. Joining the two was confusing. Linking a
bank again finds its earlier accounts by bank and last digits.

**Balances are kept once a day.** Every sync already asks Plaid for the account list,
which includes balances, so they cost nothing extra. Uploaded accounts have no balance
and stay out of net worth. An unlinked account counts up to its last balance and no
further.

**Earlier months are worked out when syncing, and saved.** The first sync takes today's
balance and subtracts later transactions to get the first of each month, back to the
account's start date. It repeats for a week, while old transactions still arrive. Pages
only add up saved rows. They are kept per account, so each account has a history too.
The graph shows this part dashed.

**Past investments are shares times price.** Plaid only gives today's value, so a sync
takes today's shares, undoes the trades since, and multiplies by that day's closing
price. Prices come from Yahoo Finance: free and without a key, but unofficial, so it can
stop working. It is only sent tickers. A price that is far from the bank's own means the
ticker belongs to something else, and the bank's trade prices are used. If the trades
don't explain the shares, or no prices come back, the account follows money moved in and
out instead, and the next sync tries again.

**Bank logos come from Plaid, and are stored.** The lookups are free. Loading them from
another site would tell it who banks where. `lib/bank-logos.ts` covers
banks that Plaid has none for, and any others show their name.

**A nickname is kept beside the original name.** Uploads look for the name in the
file, so replacing it would create a second account next time.

**A sync decides uncertain matches itself.** It only pairs a new row with one that
the bank no longer lists. If the amount differs, it goes to Review with the old
category.

**New wording isn't a change in a sync.** Unlike an upload, only a new amount or
account resets a category. Plaid often words a charge differently from an uploaded file, and that
filled Review with charges that hadn't changed.

**A removed charge is asked about once.** Keeping it clears its bank ID, or the
daily sync would ask again every day.

**Test banks work only in a local copy.** Made-up transactions must never mix with
real ones.

**Transactions live on the Spending page.** The card at the top swipes between the
total, a pie chart by category and six months. The list below follows its month, and
pressing a category filters it. `/transactions` redirects there, showing every month
unless the link names one.

**Themes replace CSS variables.** `lib/themes.ts` holds the built-in ones, and a test
checks that each is readable in light and dark. Someone's own theme is a JSON file they
download, edit and upload. Only hex colors are accepted, because they go into the page's
CSS, and text too close to its background is refused. Category colors stay the same in
every built-in theme, so a color keeps its meaning.

**A budget is one monthly target per category.** The same targets apply to every month,
past ones included, so there's one plan to keep. Pace isn't the share of days gone by,
since rent on the 1st would always look far ahead. `lib/budget.ts` looks at how much of
each category was spent by that day in the last six months, and falls back to an even
spread without two months to go by. Within 5% of the target counts as on pace.

**Recurring charges are worked out on each visit.** `lib/recurring.ts` links a
merchant's charges that are a month or a year apart and within a quarter of each other's
price. Three make a monthly one, and two a yearly one. Two at one price are enough for
bills and subscriptions. Rent and utilities count whatever the amount, and charges days
apart are added up as one bill. Places visited often are left out unless the price
repeats. Only what someone marks as not recurring is stored.

**Privacy between people comes from separate copies.** Accounts in one app can't see each
other, but whoever owns the database can read all of it. Encrypting each person's data with
their password would mean reworking search, rules and totals, and the owner could still
change the code. So `docs/setup.md` helps each person run their own. It downloads the files
without Git history, because Vercel can refuse commits written by someone else.
