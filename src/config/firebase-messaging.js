// src/config/firebase-messaging.js
// FCM (web push) client setup. The `firebase` SDK is loaded lazily so it never
// lands in the main bundle for users who don't enable notifications.
//
// Env vars (Netlify + local .env):
//   VITE_FIREBASE_API_KEY        (already exists)
//   VITE_FIREBASE_SENDER_ID
//   VITE_FIREBASE_APP_ID
//   VITE_FIREBASE_VAPID_KEY
//   VITE_FIREBASE_PROJECT_ID     (optional — derived from VITE_FIREBASE_DB_URL if absent)

import { FIREBASE_DB_URL } from "./firebase";

const projectIdFromDbUrl = () => {
  const m = /^https:\/\/(.+?)-default-rtdb\./.exec(FIREBASE_DB_URL || "");
  return m ? m[1] : undefined;
};

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || projectIdFromDbUrl(),
  messagingSenderId: import.meta.env.VITE_FIREBASE_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY;

// iOS Safari only exposes Notification/PushManager once the app is installed
// to the Home Screen, so this also returns false in a normal iOS browser tab.
export const isPushSupported = () =>
  typeof window !== "undefined" &&
  "Notification" in window &&
  "serviceWorker" in navigator &&
  "PushManager" in window;

export const isMessagingConfigured = () =>
  Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.projectId &&
      firebaseConfig.messagingSenderId &&
      firebaseConfig.appId &&
      VAPID_KEY,
  );

export const getNotificationPermission = () =>
  isPushSupported() ? Notification.permission : "unsupported";

// Must be called from a user gesture (button click) — browsers block or
// auto-deny permission prompts fired on page load.
export const requestNotificationPermission = async () => {
  if (!isPushSupported()) return "unsupported";
  return Notification.requestPermission();
};

// serviceWorker.ready never resolves if /sw.js failed to register, so cap it.
const getSwRegistration = () =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("service worker not ready")), 8000),
    ),
  ]);

// Returns the device's FCM token, or null if push isn't available / allowed.
// Reuses the existing /sw.js registration — no separate firebase-messaging-sw.js.
export const getFcmToken = async () => {
  if (!isPushSupported() || !isMessagingConfigured()) return null;
  if (Notification.permission !== "granted") return null;

  const [{ initializeApp, getApps, getApp }, { getMessaging, getToken, isSupported }] =
    await Promise.all([import("firebase/app"), import("firebase/messaging")]);

  if (!(await isSupported())) return null;

  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  const serviceWorkerRegistration = await getSwRegistration();

  return getToken(getMessaging(app), {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration,
  });
};
