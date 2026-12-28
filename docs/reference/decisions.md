# Decisions

**Unchanged keeps, changed resets.** The owner's rule. "Changed" means amount,
merchant or account. Date and pending status don't count, because nearly every
card purchase changes those when it posts.

**Uncertain matches are asked about.** Without transaction IDs, a new amount
could be a changed charge or a different one. Guessing wrong either loses a
correction or hides a purchase.

**Personal payments come before rules.** The owner wants to be asked every time.

**Missing is flagged, not deleted.** A short or filtered export would otherwise
erase history.

**One password, no accounts.** There is one user. `APP_PASSWORD_HASH` sets the
first password, and one chosen in the app replaces it. Setting a new
`APP_PASSWORD_HASH` takes over again, so recovery needs access to the hosting
account rather than an email address.

**Temporary passwords open nothing but the change page.** The site and its code
are public, so a short or shared password must never reach transactions.

**WebSocket database driver.** Neon's HTTP driver has no interactive
transactions, and a half-saved upload is unacceptable.

**Manual uploads for now.** Claude's linked bank accounts can't be used in
scheduled tasks (checked December 2026). `commitImport` takes plain rows, so an
automatic source can call it later.
