# API

Create a key in Settings, API access. A read-only key can't use the actions that change
something. Send every request with it:

```bash
curl https://freefin-app.vercel.app/api/v1/get_spending \
  -H "Authorization: Bearer ff_your_key" \
  -d '{"month": "2026-11"}'
```

- `POST /api/v1/{action}` with a JSON body runs an action. All input goes in the body, so
  it stays out of server logs.
- `GET /api/v1` lists the actions your key can use, with a JSON schema for each one's input.
- Amounts are dollars. In transactions, money out is negative.
- Categories and accounts can be given by name or id.
- Errors come as `{"error": "..."}`: 400 for bad input, 401 for a bad key, 403 when the key
  can only read, 404 for an unknown action.

| Read                  | Change              |
| --------------------- | ------------------- |
| `search_transactions` | `set_category`      |
| `get_spending`        | `split_transaction` |
| `get_income`          | `set_note`          |
| `list_recurring`      | `rename_merchant`   |
| `list_accounts`       | `resolve_review`    |
| `get_net_worth`       | `save_rule`         |
| `get_investments`     | `change_rule`       |
| `list_review`         | `save_category`     |
| `list_categories`     | `mark_recurring`    |
| `list_rules`          | `sync_banks`        |
| `get_budget`          | `set_budget`        |
|                       | `undo_last`         |
