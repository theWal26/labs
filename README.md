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

## History

- **v1** — the working version as of December 2026: standalone browser app plus the
  Node/Postgres server. No Firebase.
- **v2** — adds the Firebase-backed site in `docs/`, with email-and-password sign-in
  and admin-controlled accounts. v1 is untouched and still runs.
