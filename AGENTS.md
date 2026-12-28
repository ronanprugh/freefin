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
