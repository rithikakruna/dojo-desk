# DOJO DESK

Karate academy management for one academy administrator: students, batches, attendance, monthly fees, invoices, receipts, reminders and reports. Dark navy theme, works on desktop and phone.

Only the administrator can sign in. There is no student, parent or staff login.

## First run

```
npm install
npm run setup -- --email you@example.com --name "Your name" --academy "Academy name"
npm run dev
```

`npm run setup` creates `.env.local` with a fresh secret, the local database in `.data/`, and the administrator account. It asks for a password twice (hidden while you type, at least 12 characters).

Sign in at http://localhost:3000/login with the admin email and password. There is no authenticator code. Then add belts (Belts & Grading → starter set) and at least one batch before adding students.

### Forgot password

On the sign-in page choose **Forgot password?** and enter the admin email. A link to choose a new password is sent there; it works once, for 30 minutes, and using it signs out every device.

Email needs an outgoing mail account: set `SMTP_URL` in `.env.local` (see the table below) and restart the app. Until then the link is printed in the terminal window that runs the app.

No access to the email either? On the computer that runs the app, stop it (Ctrl+C) and run:

```
npm run setup -- --replace --email you@example.com --name "Your name"
```

This puts a new email and password on the one existing administrator (it never adds a second one) and signs out every session. Students, fees and all other data are kept. The same command is how you move from a test account to your own email.

For an unattended install you may pass the first password in `DD_MASTER_PASSWORD` instead of typing it; the app then makes you change it at first sign-in.

## Online version (Vercel)

1. Import this GitHub repository in Vercel, then in the project open **Storage** and add a free **Neon** Postgres database. Vercel sets `DATABASE_URL` for you.
2. In **Settings → Environment Variables** add `AUTH_SECRET` (a random value of 32+ characters, different from your local one) and `APP_URL` (the site address, e.g. `https://dojo-desk.vercel.app`). Redeploy.
3. Create the online admin from this computer: put the database address in a file named `.env.online` (one line: `DATABASE_URL=...`, from the Neon/Vercel Storage page; never commit it), then run `npm run setup:online -- --name "Academy Admin" --academy "Your academy"`. It asks for the email and password.

The tables are created on the first visit. File uploads (logo, photos, certificates) are not available online yet: Vercel keeps no files between requests. Receipts are drawn from their saved details each time.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app for development |
| `npm run build` then `npm start` | Production build and server |
| `npm test` | Automated tests (students, invoices, payments, statuses, reminders) |
| `npm run typecheck` | TypeScript check |
| `npm run backup -- --verify` | Back up the local database and files, with a restore test (stop the app first). See `docs/BACKUP-AND-RESTORE.md` |

## Settings (environment variables)

| Name | Purpose |
|---|---|
| `AUTH_SECRET` | Required. Signs private file links. Created by setup. Never share it. |
| `DATABASE_URL` | Optional hosted PostgreSQL (e.g. Supabase). Without it, the embedded database in `.data/pglite` is used. |
| `PGLITE_DIR` | Optional folder for the embedded database (default `.data/pglite`). |
| `STORAGE_DIR` | Optional folder for uploaded files such as the logo (default `.data/storage`). |
| `SMTP_URL` | Optional outgoing email for password-reset links, e.g. `smtps://you%40gmail.com:APP-PASSWORD@smtp.gmail.com:465` (Gmail needs an app password). Without it the link is printed in the app's terminal. |
| `MAIL_FROM` | Optional sender shown on those emails (default: the SMTP user). |
| `APP_URL` | Address used inside the reset link (default `http://localhost:3000`). Set it if the app runs at another address. |
| `DD_MASTER_PASSWORD` | Optional, only for `npm run setup`: a temporary first password (must be changed at first sign-in). Remove it afterwards. |

The database tables are created and updated automatically the first time the app starts (files in `db/migrations/`).

## How fees work

- Settings → *Fee defaults*: a default monthly fee, a default due day, and extra payment methods (Cash and UPI are always there).
- A student's own fee and the parent's WhatsApp number are on the student's page → *Fees & payments*. A student without their own fee is billed the default.
- Invoices → *Create invoices*: pick a student, the month, the amount and the due date (one invoice), or create the month's invoices for everyone. A student never gets two invoices for the same month.
- Record payment: amount, date and method; part payments are fine. A UPI payment needs its transaction ID, so the same payment cannot be saved twice. Each payment gets a receipt (print or download PDF). Mistakes are reversed, never deleted.
- Status: **Paid** when the full amount is received; **Partially Paid** when part is received; **Overdue** when nothing is paid after the due date; **Unpaid** when nothing is paid before it.
- Reminders open WhatsApp with the message ready. You press Send in WhatsApp; the app records only that it was opened, never that it was sent.

## Where things are

- `db/migrations/` database tables, rules and money functions (PostgreSQL)
- `src/lib/services/` business logic (students, fees, invoices, reminders, reports)
- `src/app/(master)/` admin screens · `src/app/api/` PDFs and exports
- `tests/` automated tests
