# Repo conventions

Next.js 16 differs from older versions. Read the relevant guide in
`node_modules/next/dist/docs/` before using an API.

- **This repository is public.** Never commit real transactions, bank names tied
  to a person, or secrets. Test data must be made up.
- **Money** is signed integer cents; negative is money out. **Dates** are
  `YYYY-MM-DD` strings.
- **Pure core:** `lib/import`, `lib/classify.ts` and `lib/spending.ts` don't
  touch the database or Next.js.
- **Every page, action and route** checks the session first. Actions go through
  `run()` in `app/actions.ts`.
- **Every query** on someone's data uses `mine()` from `lib/server/scope.ts`, and
  every new table of it gets a `user_id`. Extend `separation.test.ts` too.
- **Personal payments:** a matching rule may sort one. Bulk edits and bank
  categories may not, so the rest wait in Review.
- **Migrations:** change `db/schema`, then `pnpm db:generate`. Don't edit a
  migration that has shipped.
- **Gates:** `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test:ci`.
- **Commits:** Conventional Commits. Tests sit beside the code.
- **Docs:** update `docs/reference/` when behavior or a decision changes.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
