# Pitwall Party (F1 Fantasy League)

Invite-only web app for a private F1 fantasy league: weekly picks, standings and money. Live at [pitwall.party](https://pitwall.party).

Unofficial fan project. See [LICENSE.txt](LICENSE.txt): all rights reserved.

## What it does
- Picks with deadlines, race results, standings and recaps
- Balances, payments and season pots
- Calendar, driver and owner cards, push reminders
- Admin area with permission groups, backup and restore, practice leagues

## Files
| File | What it is |
|---|---|
| `index.html` | Page shell and opening screen |
| `app.js` | All app logic |
| `app.css` | All styles |
| `config.js` | Supabase URL and publishable key |
| `sw.js`, `manifest.json`, `icons/` | Install, offline support and notifications |
| `CNAME` | Custom domain (do not delete) |
| `.github/workflows/keepalive.yml` | Weekly ping so the free database does not pause |

## Finding your way around `app.js`
Search for these comment headings: `permissions`, `boot`, `render`, `sign in`, `home`, `picks`, `money`, `leagues`, `admin:`, `actions`, `forms`, `event wiring`.

## Backend
- Database setup is saved in [`supabase/`](supabase/)
- Its own Supabase project (`bczqjsaqjssufnrwfcgv`)
- Scoring and admin actions run in the database (see `supabase/schema.sql`)
- The keep-alive job needs the repository secrets `SUPABASE_URL` and `SUPABASE_ANON_KEY`

## Releasing a new version
Change the version in all of these together:
1. `VERSION` in `app.js`
2. `CACHE` in `sw.js`
3. The `?v=` numbers in `index.html`
