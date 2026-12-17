import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import {
  getFcmToken,
  getNotificationPermission,
  isMessagingConfigured,
  isPushSupported,
  requestNotificationPermission,
} from "../config/firebase-messaging";
import { saveFcmToken } from "../config/notify";

// Push notification setup.
//  - autoRegister (used once in Home): if the user has ALREADY granted
//    permission, silently (re)save this device's FCM token after login.
//  - enable() (used by the Profile button): asks for permission — this must
//    come from a click, not from page load — then saves the token.
const useNotificationSetup = ({ autoRegister = false } = {}) => {
  const token = useSelector((s) => s.expenseSheet.token);
  const reduxMail = useSelector((s) => s.expenseSheet.convertedMail);
  const convertedMail = reduxMail || localStorage.getItem("sp_convertedMail") || "";

  const supported = isPushSupported() && isMessagingConfigured();
  const [permission, setPermission] = useState(getNotificationPermission);
  const [busy, setBusy] = useState(false);

  const register = useCallback(async () => {
    const fcmToken = await getFcmToken();
    if (!fcmToken || !convertedMail) return false;
    await saveFcmToken(convertedMail, fcmToken);
    return true;
  }, [convertedMail]);

  useEffect(() => {
    if (!autoRegister || !supported || !token || !convertedMail) return;
    if (permission !== "granted") return;
    register().catch(() => {});
  }, [autoRegister, supported, token, convertedMail, permission, register]);

  const enable = useCallback(async () => {
    setBusy(true);
    try {
      const result = await requestNotificationPermission();
      setPermission(result);
      if (result !== "granted") return result;
      return (await register()) ? "granted" : "error";
    } catch {
      return "error";
    } finally {
      setBusy(false);
    }
  }, [register]);

  return { supported, permission, busy, enable };
};

export default useNotificationSetup;
