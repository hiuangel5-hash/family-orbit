// Service worker that receives push reminders while Family Orbit is closed.
// The reminder messages are sent by .github/workflows/reminders.yml.
importScripts("https://www.gstatic.com/firebasejs/8.10.1/firebase-app.js");
importScripts("https://www.gstatic.com/firebasejs/8.10.1/firebase-messaging.js");

// Public identifiers only (same values as in index.html) — safe to commit.
firebase.initializeApp({
  apiKey: "AIzaSyCaOE9x9cOPmC3Eiw2xYWhz4nQMJsMNLEo",
  authDomain: "family-orbit-4ce5a.firebaseapp.com",
  projectId: "family-orbit-4ce5a",
  storageBucket: "family-orbit-4ce5a.firebasestorage.app",
  messagingSenderId: "404972770546",
  appId: "1:404972770546:web:8cb2283db5faa6363d6c6b"
});

// Initialising messaging is enough: for messages that carry a "notification"
// payload the SDK shows the notification itself and opens the app on tap.
firebase.messaging();

self.addEventListener("install", function(){ self.skipWaiting(); });
self.addEventListener("activate", function(e){ e.waitUntil(self.clients.claim()); });
