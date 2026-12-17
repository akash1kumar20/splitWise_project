// netlify/functions/sendNotification.cjs
// Receives an add/edit/delete event for a sheet, looks up the OTHER members'
// FCM tokens, and sends a push through FCM HTTP v1 (firebase-admin).
//
// NOTE: the legacy FCM "server key" API was shut down by Google, so a
// FCM_SERVER_KEY cannot work. This uses a service account instead.
//
// Env vars (Netlify → Site settings → Environment variables, scope: Functions;
// do NOT prefix with VITE_ and do NOT add to SECRETS_SCAN_OMIT_KEYS):
//   FIREBASE_ADMIN_PROJECT_ID
//   FIREBASE_ADMIN_CLIENT_EMAIL
//   FIREBASE_ADMIN_PRIVATE_KEY      (paste the key as-is, "\n" sequences are fine)
//   VITE_FIREBASE_DB_URL            (already set)

const admin = require("firebase-admin");

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const getApp = () => {
  if (admin.apps.length) return admin.app();
  return admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
      clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
      privateKey: (process.env.FIREBASE_ADMIN_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
    }),
    databaseURL: process.env.FIREBASE_DB_URL || process.env.VITE_FIREBASE_DB_URL,
  });
};

// Firebase RTDB keys can't contain . $ # [ ] /  — also guards path injection.
const isSafeKey = (s) =>
  typeof s === "string" && s.length > 0 && s.length < 200 && !/[.$#\[\]\/]/.test(s);

const clean = (v, max) =>
  String(v ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);

const displayName = (email) => {
  const local = clean((email || "").split("@")[0], 20);
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : "Someone";
};

const buildBody = ({ who, action, amount, label, sheetName, isFavour }) => {
  const inSheet = sheetName ? ` in ${sheetName} sheet` : "";
  const n = Number(amount);
  const amt = Number.isFinite(n) && n > 0 ? `₹${n.toLocaleString("en-IN")}` : "";
  const forLabel = label ? ` for ${label}` : "";

  if (action === "add") {
    if (isFavour) return `${who} added a favour/lending entry${amt ? ` of ${amt}` : ""}${forLabel}${inSheet}`;
    return `${who} added ${amt || "an expense"}${forLabel}${inSheet}`;
  }
  if (action === "edit") {
    const what = isFavour ? "a favour/lending entry" : label ? `"${label}"` : "an expense";
    return `${who} edited ${what}${amt ? ` (${amt})` : ""}${inSheet}`;
  }
  // delete
  return `${who} deleted ${isFavour ? "a favour/lending entry" : "an expense"}${label ? ` (${label})` : ""}${inSheet}`;
};

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "POST only" });

  try {
    getApp();
  } catch (err) {
    console.error("firebase-admin init failed:", err.message);
    return json(500, { error: "Server not configured" });
  }

  // 1) Authenticate the caller with their Firebase ID token.
  const authHeader = event.headers.authorization || event.headers.Authorization || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  let caller;
  try {
    caller = await admin.auth().verifyIdToken(idToken);
  } catch {
    return json(401, { error: "Invalid or expired token" });
  }

  // 2) Validate input.
  let payload;
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { error: "Bad JSON" });
  }
  const { inviteCode, action, amount, label, isFavour, senderKey } = payload;
  if (!isSafeKey(inviteCode)) return json(400, { error: "Bad inviteCode" });
  if (!["add", "edit", "delete"].includes(action)) return json(400, { error: "Bad action" });
  if (senderKey && !isSafeKey(senderKey)) return json(400, { error: "Bad senderKey" });

  const db = admin.database();
  const [membersSnap, detailsSnap] = await Promise.all([
    db.ref(`${inviteCode}/members`).once("value"),
    db.ref(`${inviteCode}/sheetDetails`).once("value"),
  ]);

  const memberKeys = [
    ...new Set(
      Object.values(membersSnap.val() || {})
        .map((m) => m && m.convertedMail)
        .filter(isSafeKey),
    ),
  ];
  if (memberKeys.length === 0) return json(404, { error: "Sheet not found" });

  // Sanity check only (senderKey comes from the client): the caller must name
  // someone who is actually in this sheet. This is not real authorization.
  if (!senderKey || !memberKeys.includes(senderKey)) {
    return json(403, { error: "Not a member of this sheet" });
  }

  const details = Object.values(detailsSnap.val() || {})[0] || {};
  const sheetName = clean(details.sheetName, 30);

  // 3) Collect every other member's device tokens.
  const recipients = memberKeys.filter((k) => k !== senderKey);
  const tokenOwner = new Map(); // token -> member key (for pruning dead tokens)
  const tokenSnaps = await Promise.all(
    recipients.map((k) => db.ref(`${k}/fcmTokens`).once("value")),
  );
  tokenSnaps.forEach((snap, i) => {
    Object.keys(snap.val() || {}).forEach((t) => tokenOwner.set(t, recipients[i]));
  });
  const tokens = [...tokenOwner.keys()].slice(0, 500);
  if (tokens.length === 0) return json(200, { sent: 0, failed: 0, pruned: 0 });

  // 4) Send. Data-only message → our own sw.js `push` handler shows it, so the
  //    notification is never shown twice.
  const message = {
    tokens,
    data: {
      title: "SplitExpense 💸",
      body: buildBody({
        who: displayName(caller.email),
        action,
        amount,
        label: clean(label, 40),
        sheetName,
        isFavour: Boolean(isFavour),
      }),
      url: "/home",
    },
    webpush: { headers: { Urgency: "high", TTL: "3600" } },
  };

  const result = await admin.messaging().sendEachForMulticast(message);

  // 5) Remove tokens FCM says are dead (uninstalled / permission revoked).
  const DEAD = new Set([
    "messaging/registration-token-not-registered",
    "messaging/invalid-registration-token",
  ]);
  const removals = [];
  result.responses.forEach((r, i) => {
    if (!r.success && r.error && DEAD.has(r.error.code)) {
      removals.push(db.ref(`${tokenOwner.get(tokens[i])}/fcmTokens/${tokens[i]}`).remove());
    }
  });
  await Promise.allSettled(removals);

  return json(200, {
    sent: result.successCount,
    failed: result.failureCount,
    pruned: removals.length,
  });
};
