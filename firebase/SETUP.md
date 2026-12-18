# Setting up Firebase

About twenty minutes, once. Do the steps in order — step 5 is what keeps the data private,
so do not let anyone sign in before it is done.

## 1. Create the project

1. Go to <https://console.firebase.google.com> and **Add project**. Name it anything.
2. Turn Google Analytics **off** — nothing here needs it.

## 2. Create the database

1. **Build → Realtime Database → Create Database**.
2. Pick a location near New Jersey (`us-central1` is fine).
3. Choose **Start in locked mode**. Locked is correct: step 5 replaces the rules.

Note the URL it gives you, like `https://your-project-default-rtdb.firebaseio.com`.

**Realtime Database, not Firestore.** Firestore bills per document, and one import of
17,489 records would use nearly its whole free daily write quota in a single action.

## 3. Turn on email sign-in

**Build → Authentication → Get started → Email/Password → Enable.** Leave
*Email link (passwordless sign-in)* **off**: the free plan allows only five of those
emails a day, which runs out during your first week.

## 4. Put the config in the page

**Project settings → General → Your apps → Web app (`</>`)**. Register the app, copy the
config object, and paste the values into `docs/firebase-config.js`.

Those values are public by design and safe to commit. A **service-account key** is not —
never put one in this repository.

## 5. Install the security rules — do not skip this

**Realtime Database → Rules**, paste the whole of `firebase/database.rules.json`, **Publish**.

Until this is done the database is either wide open or fully closed, and neither is what
you want. The rules say: nothing is readable or writable unless your email is on the
allowlist under `/users`, which only an admin can change.

## 6. Make yourself the first admin

There is a deliberate chicken-and-egg here: only an admin can add people, so the first
admin is added by hand. That is the one moment the console is required.

1. **Authentication → Users → Add user**. Enter your email and a password.
2. **Realtime Database → Data**, and build this by hand:

```
users
  └─ your,email@example,com        ← your address, dots replaced by commas
       ├─ email : "your.email@example.com"
       ├─ name  : "Your Name"
       └─ role  : "admin"
```

The key uses commas because a Firebase key cannot contain a dot. The `email` value
underneath keeps the real dots.

3. Open the site and sign in. You should land in the app as an admin.

Everyone after you is added from the **Admin** tab — no console needed again.

## 7. Publish the site

In the GitHub repository: **Settings → Pages → Source: Deploy from a branch**, branch
`main`, folder **`/docs`**. GitHub gives you a URL like
`https://yourname.github.io/records-app/`. That is the link your volunteers use.

Back in Firebase: **Authentication → Settings → Authorized domains → Add domain**, and
add `yourname.github.io`. Sign-in is refused from domains not on that list.

## 8. Load the data

Sign in as admin → **Import / Export** → choose **Truncate and reload** → pick your master
`.xlsx`. 17,489 records take a minute or two to upload. Everyone else sees them within a
second of loading the page.

## Costs

Nothing, at this size. The free plan covers 1 GB stored and 360 MB downloaded a day; this
dataset is about 13 MB, and a full load is about 12.6 MB, so roughly 28 full loads a day
would fit. After the first load each browser only receives changes, which are a few bytes.

You never need to add a card. If you did go to pay-as-you-go, storing this would cost
around six cents a month.

## If something is wrong

**"Firebase is not configured yet"** — `docs/firebase-config.js` still has the placeholder
values, or the commit has not published yet. GitHub Pages takes a minute.

**"This account has no access"** — the account exists but the email is not under `/users`.
Correct for a stranger; for a colleague, add them from the Admin tab.

**"Permission denied" when saving** — the rules are working. Either the record is outside
the cities assigned to that user, or the person was removed from the allowlist.

**Sign-in fails with `auth/unauthorized-domain`** — add your GitHub Pages domain in step 7.

**Nothing loads and the console shows a CORS or network error** — check `databaseURL` in
the config matches the database you created.
