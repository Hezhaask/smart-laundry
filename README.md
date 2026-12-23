# Smart Laundry

Management system for a laundry and dry cleaning business: orders, customers, payments, expenses, delivery, inventory, staff, reports and WhatsApp. Kurdish Sorani (default), Arabic and English, on phones, tablets and computers.

![Dashboard](docs/screenshots/dashboard.png)

**ڕێنمایی دامەزراندن بە کوردی: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**

## Stack

| Part | Choice |
|---|---|
| App | React 19, TypeScript, Tailwind CSS 4, Vite, installable PWA |
| Database, login, API | Supabase (Postgres with row level security) |
| Server code | 4 Supabase edge functions: `admin-users`, `whatsapp-send`, `whatsapp-webhook`, `dispatch` |
| Hosting | Vercel, Cloudflare Pages or Netlify (config for all three is included) |

## How it is protected

- Permissions live in the database, not in the screens. Orders and money can only change through SQL functions that check the caller's role.
- `payments`, `expenses`, stock movements, status history and the audit log are append-only. A mistake is corrected by a reversal entry. Even the service key cannot edit them.
- Laundry and delivery staff have no table access. They receive only their assigned work, and laundry staff see no prices or customer data.
- There is no public sign-up. The first account becomes the owner; the owner creates the rest.

## Accounting rules

- **Order value** is what was sold. **Collected** is money actually received. They are never mixed.
- Each ledger row stores its effect on cash, on the order and on customer credit, so partial payments, credit and refunds cannot be counted twice.
- Net profit = order value without tax, minus expenses. Net cash = collected minus expenses.
- Cancelled orders are not revenue, and a paid order cannot be cancelled until the money is refunded or moved to credit.

## WhatsApp

Without credentials: one-tap chats with a prefilled message. The history shows "chat opened", never "sent". With the WhatsApp Business Cloud API: direct sending, PDF receipts, automatic messages, and sent / delivered / read status taken only from Meta's signed webhooks.

## Development

```bash
npm install
cp .env.example .env.local   # fill in the two Supabase values
npm run dev
# .env.production holds the live site's public values. For a local production build, override them in .env.production.local
```

| Command | Does |
|---|---|
| `npm run build` | typecheck and production build |
| `npm run setup:sql` | regenerate `supabase/setup.sql` after adding a migration |
| `npm run test:db` | 20 database, role and accounting tests |
| `node --test tests/functions.test.mjs` | 7 edge function tests (Meta's API is mocked) |
| `npm run test:e2e` | 22 browser steps in three languages |

The tests need the local stack in `tests/stack` (Postgres 16, Supabase Auth and PostgREST binaries); `.github/workflows/ci.yml` shows the exact setup. Tests only ever touch that local database.

## Layout

```
src/pages        one file per area of the app
src/components   shared interface, receipt, WhatsApp, item editor
src/lib          translations, data access, formatting, PDF/Excel/CSV output
supabase         migrations, setup.sql, edge functions
tests            database, function and browser tests
```
