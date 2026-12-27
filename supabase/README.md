# Database setup

A copy of this app's structure in the Supabase project **Public Apps**, taken Dec 14, 2026 and updated Dec 26, 2026 (new-account alert, League Admin money visibility).

- `schema.sql`: tables, views, rules, permissions, functions and scheduled jobs
- `functions/`: server functions

It holds **no data and no secrets**, so it is not a backup of what you have entered.

## Rebuilding
Run `schema.sql` once on a new, empty Supabase project. It was checked on a local PostgreSQL 16 test server with stand-ins for Supabase's own parts, not on a real Supabase project.

- `notif_config` needs its settings row, including new push keys, a secret and the function address.
- Email needs the `SMTP_USER` and `SMTP_PASS` function secrets.
- `send-notifications` runs with "verify JWT" off and checks its own secret.

## Keeping it current
This is a snapshot. Update it whenever the database changes.
