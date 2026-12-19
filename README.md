# Bergen NJ records app

Two ways to run the same app. Pick one; both are kept here.

| Folder | What it is | Data lives | Needs |
|---|---|---|---|
| `standalone/` | Single HTML file, open it directly | That browser only | Nothing |
| `docs/` | Published site, shared data | Firebase Realtime Database | A Firebase project |
| `server/` | Node + Postgres version | Postgres | A host that runs Node |

`server/` is **not used by the published site**. It is kept intact for later, if the
permission rules ever need to move back behind a server that cannot be bypassed.

## Which one is live

GitHub Pages serves `docs/`. Settings → Pages → Source: *Deploy from a branch*,
branch `main`, folder `/docs`.

## Setting up Firebase

See `firebase/SETUP.md`. Read `firebase/SECURITY.md` before letting anyone in —
the repository is public, so the database rules are the only thing protecting the data.

## Sign-in

Email and password. Accounts are created by an admin from the Admin tab — there is no
public sign-up, and signing up elsewhere grants nothing, because access is decided by an
allowlist that only an admin can edit. See `firebase/SECURITY.md`.

## History

- **v1** (tagged `v1`) — the working version as of December 2026: standalone browser app
  plus the Node/Postgres server. No Firebase.
- **v2** — adds the Firebase-backed site in `docs/`, with email-and-password sign-in and
  admin-controlled accounts. v1 is untouched and still runs.

`git checkout v1` returns the whole tree to the earlier state. `PUSH.md` has the details.

## Files

```
docs/            the published site (GitHub Pages serves this folder)
  index.html         the app, Firebase-backed
  firebase-config.js your project's config — the one file to fill in
firebase/
  database.rules.json  security rules — paste into the Firebase console
  SETUP.md             twenty-minute setup walkthrough
  SECURITY.md          who can reach the data, and the two known limits
standalone/      the browser-only app, unchanged, no network needed
server/          the Node + Postgres server, kept for later
PUSH.md          how to get this onto GitHub
```
