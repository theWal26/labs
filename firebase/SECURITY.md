# Who can reach the data

The repository is public and the site is public. Neither holds any records. This page
explains exactly what stops an outsider, and the two places where that could go wrong.

## What is in the public repository

| In the repo | Sensitive? |
|---|---|
| The app's HTML and JavaScript | No |
| The Firebase web config in `docs/firebase-config.js` | **No** — it names the project, it grants nothing |
| Security rules | No — publishing them changes nothing |
| Any record, name or address | **None are in the repo** |

Google intends the web config to be public; every Firebase web app ships one. Access is
decided by the rules and by sign-in, not by hiding that config.

A **service-account key** is the opposite: it bypasses every rule. One must never be
committed. `.gitignore` blocks the usual filenames, but do not work around it.

## The three locks

**1. You must be signed in.** Every rule begins with `auth != null`. Signed out, the
database returns nothing at all.

**2. You must be on the allowlist.** Every rule then requires your email to exist under
`/users`, which only an admin can write. This is the lock that matters: a stranger who
finds the repository, copies the config and signs up gets an account that **reads no
records, sees no user list and writes nothing.** Creating an account grants nothing.

**3. Writes are scoped by city.** A user with cities assigned may only write a record
that sits in one of their cities both before and after the change — so they cannot
capture another city's record by rewriting its City field. Admins write anywhere.

Removing someone from the allowlist in the Admin tab cuts their access off at once, on
their next read or write. Their sign-in account still exists; delete it in
**Authentication → Users** if you want it gone entirely.

## What the rules deliberately do not do

**Every allowlisted volunteer can read every record.** A Realtime Database read cannot be
filtered row by row from a rule — read access to the record list is all or nothing. The
app shows each person only their assigned cities, but someone determined could read the
rest through the browser console. Writes are genuinely restricted; reads are not.

If that is not acceptable, the fix is to store records grouped by city
(`/records/PARAMUS/...`) and grant read per city. It is more complex, and records move
between cities when city names are normalised, so it was not done here.

**Conflict detection is client-side.** The old Node server compared the value you started
editing against the stored value before writing. A rules language cannot express that, so
the app does it. A bug or a tampered-with browser could skip it. For a small group that
knows each other this is a reasonable trade; it is a genuine step down from the server.

## Worth doing, not required

**Restrict the API key.** Google Cloud Console → APIs & Services → Credentials → your
browser key → Website restrictions → add `yourname.github.io`. This does not protect the
database — the rules do — but it stops the key being used from other sites.

**Keep authorized domains tight.** Authentication → Settings → Authorized domains should
list only your GitHub Pages domain (and `localhost` while testing).

**Watch the usage graph.** Realtime Database → Usage. A sudden jump in downloads is the
first sign something is reading more than it should.

**Export regularly.** Import / Export → Download .xlsx. That file is the backup, and the
way out if you ever leave Firebase.

## If you think something leaked

1. Admin tab → remove the unexpected account from the allowlist. Access stops immediately.
2. Authentication → Users → delete the account.
3. Realtime Database → Rules → confirm they still match `database.rules.json`. An
   accidentally published test rule like `".read": true` would undo everything above.
4. Export the data and check the `last_modified_by` column for edits you do not recognise.
