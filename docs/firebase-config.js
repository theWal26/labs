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
  apiKey: "AIzaSyCRyJWnOWBiiuEWd3-d_EzSEbFIddXuNck",
  authDomain: "data-management-app-3cc17.firebaseapp.com",
  databaseURL: "https://data-management-app-3cc17-default-rtdb.firebaseio.com", 
  projectId: "data-management-app-3cc17",
  storageBucket: "data-management-app-3cc17.firebasestorage.app",
  messagingSenderId: "537869211807",
  appId: "1:537869211807:web:5b203e2d301409b82deaaa"
};

// Import the functions you need from the SDKs you need
//import { initializeApp } from "firebase/app";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
//const firebaseConfig = {
  //apiKey: "AIzaSyCRyJWnOWBiiuEWd3-d_EzSEbFIddXuNck",
  //authDomain: "data-management-app-3cc17.firebaseapp.com",
  //projectId: "data-management-app-3cc17",
  //storageBucket: "data-management-app-3cc17.firebasestorage.app",
  //messagingSenderId: "537869211807",
  //appId: "1:537869211807:web:5b203e2d301409b82deaaa"
//};

// Initialize Firebase
//const app = initializeApp(firebaseConfig);