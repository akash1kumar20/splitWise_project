// src/config/notify.js
// Client-side helpers for push notifications:
//  - save / remove this device's FCM token in Firebase DB
//  - ask the Netlify function to notify the other members of a sheet
// Everything here is best-effort: a failed notification must never break
// the expense flow, so errors are swallowed.

import axios from "axios";
import { FIREBASE_DB_URL } from "./firebase";
import { refreshIdToken } from "./tokenUtils";

const TOKEN_KEY = "sp_fcm_token";
const REGISTERED_KEY = "sp_fcm_registered"; // "<convertedMail>|<token>"
const ENDPOINT = "/.netlify/functions/sendNotification";

const tokenUrl = (mail, token) =>
  `${FIREBASE_DB_URL}/${mail}/fcmTokens/${encodeURIComponent(token)}.json`;

// Stored at /{convertedMail}/fcmTokens/{token}. The token is the key, so the
// same device registering twice just overwrites itself (no duplicates).
export const saveFcmToken = async (convertedMail, token) => {
  if (!convertedMail || !token) return;
  const registered = `${convertedMail}|${token}`;
  if (localStorage.getItem(REGISTERED_KEY) === registered) return;

  await axios.put(tokenUrl(convertedMail, token), { createdAt: Date.now() });
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(REGISTERED_KEY, registered);
};

// Call BEFORE clearing localStorage / the auth token on logout, otherwise the
// old account keeps pushing to this device. Capped so logout never hangs.
export const removeFcmToken = async () => {
  const token = localStorage.getItem(TOKEN_KEY);
  const mail = localStorage.getItem("sp_convertedMail");
  if (!token || !mail) return;
  try {
    await Promise.race([
      axios.delete(tokenUrl(mail, token)),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch {
    /* best effort */
  }
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REGISTERED_KEY);
};

const post = (idToken, body) =>
  fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(body),
    keepalive: true,
  });

// action: "add" | "edit" | "delete"
// label:  the expense note (or category) shown in the notification
// Don't await this from UI code — it's fire-and-forget.
export const sendNotification = async ({
  inviteCode,
  action,
  amount,
  label,
  isFavour = false,
}) => {
  try {
    if (!inviteCode || !action) return;
    const body = {
      inviteCode,
      action,
      amount,
      label,
      isFavour,
      senderKey: localStorage.getItem("sp_convertedMail") || "",
    };

    let idToken = localStorage.getItem("split-token");
    if (!idToken) return;

    let res = await post(idToken, body);
    if (res.status === 401) {
      idToken = await refreshIdToken();
      if (idToken) await post(idToken, body);
    }
  } catch {
    /* best effort */
  }
};
