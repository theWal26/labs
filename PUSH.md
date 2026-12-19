# Getting this onto GitHub

The folder is already a git repository with two commits, so the history is intact:
`v1` is today's working version, `v2` adds Firebase. Nothing was squashed.

```bash
git log --oneline
#  <hash>  v2: Firebase Realtime Database + email/password sign-in
#  <hash>  v1: working version — standalone app and Node/Postgres server
```

## Push it

1. Create an empty repository on GitHub. **Do not** let it add a README or .gitignore —
   this folder already has both.
2. From inside this folder:

```bash
git remote add origin https://github.com/YOURNAME/records-app.git
git branch -M main
git push -u origin main
git push --tags
```

## Turn on the site

**Settings → Pages → Source: Deploy from a branch → branch `main`, folder `/docs`.**

A minute later the app is at `https://YOURNAME.github.io/records-app/`.

## Then

Work through `firebase/SETUP.md`. Until the config is filled in, the page loads and tells
you it is not configured yet — it holds no data of its own.

## Going back to v1

v1 is a tag, so it stays reachable whatever happens next:

```bash
git show v1:standalone/data-management-app.html > rescue.html   # just the old app
git checkout v1                                                 # the whole tree
```

`standalone/data-management-app.html` still works in v2 as well — open it directly and it
runs browser-only, with no Firebase and no network.
