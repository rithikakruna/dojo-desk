# Backup and restore

Daily automatic backups depend on the hosting plan that will hold real data (open decision **G3**). Until then:

## Local (embedded database in `.data/`)

1. Stop the app (close the terminal running `npm run dev` or `npm start`).
2. Run:

   ```
   npm run backup -- --verify
   ```

   This writes `backups/<date-time>/` containing:
   - `database.tar.gz`: the whole database
   - `files/`: photos, certificates, logos and stored receipt PDFs
   - `counts.json`: row counts at the time of the backup

   `--verify` restores the copy in memory and checks that the row counts match. A backup that fails this check is reported as failed.
3. Copy the `backups/<date-time>` folder somewhere safe (another disk or cloud drive). It contains personal data: keep it private.

### Restore

1. Stop the app.
2. Rename the current `.data/pglite` folder (for example to `.data/pglite-old`). Do not delete it until the restore is checked.
3. Restore with PGlite's loader. One way, from the project folder:

   ```
   npx tsx -e "import {PGlite} from '@electric-sql/pglite'; import fs from 'node:fs'; const db = new PGlite({ dataDir: '.data/pglite', loadDataDir: new Blob([fs.readFileSync(process.argv[1])]) }); await db.waitReady; await db.close();" backups/<date-time>/database.tar.gz
   ```

4. Copy `backups/<date-time>/files` back to `.data/storage`.
5. Start the app and check a few students, invoices and payments.

## Hosted PostgreSQL (DATABASE_URL set, for example Supabase)

- Turn on the host's daily backups and point-in-time recovery if the plan allows.
- For your own copy: `pg_dump --format=custom --no-owner "$DATABASE_URL" > dojo-desk.dump`
- Restore into an empty database: `pg_restore --no-owner --dbname "$NEW_DATABASE_URL" dojo-desk.dump`
- Back up the file storage separately.

## Data export

Settings → **Download all data (Excel)** gives one sheet per table for the Master's own records. Money columns are in paise (divide by 100 for rupees). It is not a backup: use the steps above to restore.
