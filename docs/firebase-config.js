// Paste your Firebase web config here, then commit. Steps: firebase/SETUP.md
//
// These values are NOT secrets. Google publishes them in every web app — they name
// the project, they do not grant access to it. What keeps the data private is the
// rules in firebase/database.rules.json plus the allowlist under /users: an account
// that is not on that list can read nothing, whoever created it.
//
// What must NEVER go in this repository is a service-account key (a JSON file with
// "private_key" in it). That one does bypass the rules. .gitignore blocks the usual
// filenames, but do not work around it.

window.FIREBASE_CONFIG = {
  apiKey: "PASTE_YOUR_API_KEY",
  authDomain: "PASTE_YOUR_PROJECT.firebaseapp.com",
  databaseURL: "https://PASTE_YOUR_PROJECT-default-rtdb.firebaseio.com",
  projectId: "PASTE_YOUR_PROJECT",
  storageBucket: "PASTE_YOUR_PROJECT.appspot.com",
  messagingSenderId: "PASTE_SENDER_ID",
  appId: "PASTE_APP_ID"
};
