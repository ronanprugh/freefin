INSERT INTO "categories" ("user_id", "id", "name", "kind", "sort", "system")
SELECT u."id", 'atm', 'ATM withdrawals', 'expense', 115, false FROM "users" u
ON CONFLICT DO NOTHING;
