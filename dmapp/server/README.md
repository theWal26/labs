# Bergen Records — shared data edition (v2)

One dataset. The admin imports it once; everyone else opens the same URL and edits the same rows.
No per-user files, no splitting, no collating, no merging.

## What changed from v1

In v1 the server only held accounts — records still lived in each person's browser, so nobody saw
anyone else's work. That was the whole point of deploying, and it didn't do it. Now both users and
records live in Postgres.

| | v1 | v2 |
|---|---|---|
| Accounts | Server (`users.json`) | Postgres |
| Records | Each browser | Postgres, shared |
| Seeing others' edits | Export/import files | Automatic, ~15 s |
| Split / collate | Required | Optional, for offline work only |
| Survives republish | No — filesystem resets | Yes |

That last row matters even for v1: Replit's deployment filesystem resets on publish, so a
`users.json` on disk can disappear and drop everyone back to the "no admin yet" screen.

## Deploying

1. In your repl, open the **Database** tool and create the PostgreSQL database. It sets `DATABASE_URL`
   automatically — you don't need to copy it anywhere.
2. Upload these files, keeping the layout:
   ```
   server.js
   store-pg.js
   store-memory.js
   package.json
   schema.sql          (reference only — tables are created on boot)
   .replit
   replit.nix
   public/index.html
   ```
3. Press **Run**. The startup banner should say `Storage : postgres`.

If it says `Storage : memory`, `DATABASE_URL` isn't set and data will not survive a republish. Fix
that before letting anyone in.

The one dependency is `pg`, installed automatically by the run command. Tables are created on first
boot, so there's no migration step to run by hand.

## Migrating from v1

Do this in one sitting, because anything left in someone's browser afterwards won't come across.

1. Ask everyone to open the old app and export their file.
2. In the old app, use Admin → Collate to merge them all, then export the master.
3. Deploy v2, log in as admin, and import that master from Import / Export.
4. Recreate users in Admin. Accounts don't carry over — v1 stored them in a file, v2 in Postgres.
5. Have everyone open the URL. They'll see the shared data immediately.

Keep the v1 export. It's your rollback.

## Day to day

**Users** open the URL and edit. Other people's changes appear within about 15 seconds, or
immediately if you press the refresh button next to your name. The **Shared** badge in the header
means you're connected; **Offline** means the server is unreachable and you're seeing cached data.

**Admin** additionally imports the dataset, manages users and cities, and uses the Groups tab.

Split and collate are still there, now marked optional. They're only useful if someone wants to work
on paper or in Excel away from a connection.

## How concurrent editing behaves

Only the fields you actually changed are sent, not the whole record. So if Rajesh writes a comment
while Ananya adds a visit date to the same household, both land — they touched different fields.

If two people change the *same* field, the later save wins, but the record is flagged rather than
silently overwritten: `conflict_note` says which field, `conflict_with` names both people, and the
person who saved second sees a banner. Add the `conflict_note` column from the Columns button on
Records and filter it to review them.

Users assigned to specific cities can only read *and* write records in those cities. An out-of-scope
edit is refused by the server, so it holds even if someone tampers with the page.

## Measured performance (17,489 real records)

| | |
|---|---|
| Import whole dataset | 231 ms |
| First sync for a new user | 358 ms, 9 pages, 0.69 MB gzipped (from 6.73 MB raw) |
| Returning user, nothing changed | 3 ms, 45 bytes |
| Returning user, one record changed | 3 ms, 542 bytes |
| Bulk folder assignment, 5,000 records | 45 ms |

The delta sync is what keeps this cheap: the browser remembers the highest `rev` it has seen and asks
only for rows above it, so the full transfer happens once and almost never again.

## Backups

Postgres is durable, but it is not a backup. Two habits:

- Export the .xlsx from Import / Export regularly and keep it in Drive. It's readable by anything and
  needs no software to restore.
- Replit's Database tool can also dump the database directly.

Anyone can restore from an export by importing it as admin.

## Security, stated plainly

Identity is still an email address in a request header, with no passwords, plus the optional shared
`APP_PASSCODE`. Someone who knows the URL and a colleague's email can sign in as them, and the data
is now on a server rather than only in people's browsers.

For ten people who all know each other, working a community list, that remains a reasonable trade.
It stops being reasonable if the group grows or the data gets more sensitive. The upgrade path is
per-user passwords with hashed storage and signed sessions.

## Honest note on testing

Every route, the sync logic, conflict handling, permission boundaries and the 17k-record load test
were run against the memory backend, which shares the exact same interface. The Postgres backend's
SQL has been written carefully but could not be executed here — no database was reachable from the
build environment. Watch the first boot for schema errors, and do a small import before the full one.

## Troubleshooting

**`Storage : memory` in the logs** — `DATABASE_URL` isn't set. Create the database in the Database
tool and restart.

**"Cannot find module 'pg'"** — the install didn't run. In the Shell: `npm install pg`, then Run.

**Someone sees no records** — check their assigned cities in Admin. Cities are matched uppercase and
trimmed; if the data has `Paramus` and the assignment says `PARAMUS` they still match, but a typo
won't. The Groups tab's city cleanup is worth running first.

**Edits not appearing for others** — the poll is every 15 seconds and pauses in background tabs. The
refresh button next to your name forces it.

---

## Truncate and reload

Import / Export offers the admin two modes.

**Merge** (default) updates matching records and adds new ones. Nothing is deleted. This is the safe
routine top-up.

**Truncate and reload** deletes every record first, then loads the file as the entire dataset. Use it
when the spreadsheet is the definitive version and you want the database to match it exactly — after
a big offline cleanup, or to recover from a bad import. It asks for confirmation showing how many
records will go and how many will replace them, and reports the counts afterwards.

There is also **Empty the shared dataset** in the danger zone, which removes everything without
loading a replacement. Truncate and reload is usually what you want instead, since it swaps the data
in one step rather than leaving a gap where people can see an empty list.

Both affect everyone. There is no undo. Export first.

### Why this needed a dataset epoch

Delta sync asks the server for rows changed since the last revision the browser saw. A deletion
removes the row outright, so there is nothing above that revision to send — a browser holding a
cached copy would keep showing deleted records indefinitely. Tested directly: after replacing a
500-record dataset with a different 100-record one, a client without this protection ended up holding
600 records, 500 of them deleted from the server.

So the database carries an `epoch` number that increments on every truncate. Every sync response
includes it, and a client that sees a different epoch than the one its cache was built against throws
the cache away and reloads from scratch. The same test with the check in place leaves the client
holding exactly the 100 records the server has, with a banner explaining the refresh.

Users don't need to do anything: within about 15 seconds their view refreshes itself.

### Doing it from SQL instead

For a manual reset via the Database tool, delete the rows and bump the epoch in the same transaction,
or connected browsers will keep serving stale data from cache:

```sql
BEGIN;
DELETE FROM records;
UPDATE app_meta SET value = ((value)::bigint + 1)::text WHERE key = 'epoch';
COMMIT;
```

Then import a file from the app to repopulate. Do not use `TRUNCATE records` on its own.

---

## Folder naming in the Groups tab

Groups produced `PARAMUS-01`, `PARAMUS-02` and so on. The name is now a template you control, with a
live preview beside the box and one-click presets.

| Token | Becomes |
|---|---|
| `{city}` | City name, e.g. `PARAMUS` |
| `{n}` / `{nn}` | Sequence number, plain or zero-padded |
| `{of}` | How many folders that city has |
| `{count}` | Records in this folder |
| `{date}` | Today, as `20260905` |
| `{filter}` | Short label built from your filter rules |

`{filter}` is the one worth knowing about. It turns the rules you set at the top of the tab into a
compact label, so a round filtered to *City contains paramus*, *Visit Again is Y*, excluding
*Do Not Visit is Y* gives folders named `Paramus-VisitAgainY-noDoNotVisitY-01`. The template
`{city}-{filter}-{nn}` puts both in. Rules beyond the first three are left out to keep names usable.

Two details that avoid nasty surprises:

**Numbering follows the template.** `{n}` counts within a city, which only makes sense if the name
mentions the city. Leave `{city}` out and every city would restart at `01`, so the number runs across
the whole batch instead — `Round1-01` through `Round1-143` rather than a dozen collisions.

**Names are guaranteed unique.** `folder_custom` is what Split, filtering and export all key on, so
duplicates would quietly merge separate rounds. Any collision gets a suffix: a template of just
`Round1` yields `Round1`, `Round1-2`, `Round1-3`.

You can also edit any individual name directly in the preview table before applying — useful for the
one folder that needs a note on it. Apply refuses to run if two names match after your edits.

Tested across five templates on the full 17,489 records: every one produced unique names with all
records assigned and no folder over the size cap.
