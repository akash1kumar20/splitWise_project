import { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthContext from "../../store/auth-context";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { useDispatch, useSelector } from "react-redux";
import { themeSliceActions } from "../../store/themeSlice";
import { expenseSheetActions } from "../../store/expenseSheetSlice";
import DemoVideo from "./DemoVideo";
import useNotificationSetup from "../customHooks/useNotificationSetup";
import { removeFcmToken } from "../config/notify";

const Profile = () => {
  const userMail = useSelector((state) => state.expenseSheet.userMail);
  const [themeHanlder, setThemeHandler] = useState(false);
  const [openDemo, setOpenDemo] = useState(false);
  const navigate = useNavigate();
  const autCtx = useContext(AuthContext);
  const dispatch = useDispatch();
  const notif = useNotificationSetup();

  const enableNotifications = async () => {
    const result = await notif.enable();
    if (result === "granted") {
      toast.success("Notifications enabled on this device", { theme: "dark", autoClose: 1500, position: "top-right" });
    } else if (result === "denied") {
      toast.warning("Blocked — allow notifications in your browser settings", { theme: "dark", autoClose: 2500, position: "top-right" });
    } else if (result === "error") {
      toast.error("Could not enable notifications. Try again.", { theme: "dark", autoClose: 2000, position: "top-right" });
    }
  };

  const logoutHandler = async () => {
    // Stop pushes for this account on this device. Must run before the token
    // and localStorage are cleared below (it needs both to call Firebase).
    await removeFcmToken();
    // Preserve tutorial keys so users don't see the tour again after logout
    const tutorialKeys = ["sp_home_tutorial_done", "sp_sheet_tutorial_done"];
    const saved = {};
    tutorialKeys.forEach((k) => {
      const v = localStorage.getItem(k);
      if (v) saved[k] = v;
    });
    localStorage.clear();
    Object.entries(saved).forEach(([k, v]) => localStorage.setItem(k, v));
    // ✅ Clear Redux store token — without this, Home.jsx still sees the
    // old token in Redux and stays on /home instead of redirecting to login.
    dispatch(expenseSheetActions.setToken(null));
    autCtx.logout();
    toast.error("Logged out successfully!", {
      position: "top-right",
      theme: "dark",
      autoClose: 1000,
    });
    setTimeout(() => navigate("/"), 800);
  };

  return (
    <>
      <ToastContainer autoClose={2000} />
      <div className="bg-slate-900 w-fit flex flex-col right-2 fixed text-white px-5 mt-1 rounded-lg py-10 border-2 border-slate-400 z-40">
        <span className="text-center font-bold underline text-sm">{userMail}</span>
        <button
          className="bg-slate-500 py-2 px-4 rounded-xl mb-2 mt-5 text-white hover:bg-slate-300 active:bg-slate-300 hover:text-black active:text-black"
          onClick={() => navigate("/changePassword")}
        >
          Change Password
        </button>

        {/* ✅ Fix 6: Change Account now properly logs out and clears state */}
        <button
          className="bg-yellow-500 py-2 px-4 rounded-xl my-2 text-white hover:bg-yellow-300 active:bg-yellow-300 hover:text-black active:text-black"
          onClick={logoutHandler}
        >
          Change Account
        </button>

        <button
          className="bg-purple-500 py-2 px-4 rounded-xl my-2 text-white hover:bg-purple-300 active:bg-purple-300 hover:text-black active:text-black"
          onClick={() => setThemeHandler((t) => !t)}
        >
          Choose Theme
        </button>
        {themeHanlder && (
          <p className="flex gap-1 justify-between">
            <button
              className="bg-gray-500 py-2 px-4 rounded-xl my-2 text-white hover:bg-gray-300 active:bg-gray-300 hover:text-black active:text-black"
              onClick={() => dispatch(themeSliceActions.setTheme(false))}
            >
              Dark
            </button>
            <button
              className="bg-white py-2 px-4 rounded-xl my-2 text-black font-semibold"
              onClick={() => dispatch(themeSliceActions.setTheme(true))}
            >
              Light
            </button>
          </p>
        )}
        {notif.supported && notif.permission === "default" && (
          <button
            className="bg-indigo-500 py-2 px-4 rounded-xl my-2 text-white hover:bg-indigo-300 active:bg-indigo-300 hover:text-black active:text-black disabled:opacity-60"
            onClick={enableNotifications}
            disabled={notif.busy}
          >
            {notif.busy ? "Enabling..." : "🔔 Enable Notifications"}
          </button>
        )}
        {notif.supported && notif.permission === "granted" && (
          <p className="text-center text-xs text-green-400 my-2">🔔 Notifications on</p>
        )}
        {notif.supported && notif.permission === "denied" && (
          <p className="text-center text-xs text-slate-400 my-2">🔕 Blocked in browser settings</p>
        )}
        <button
          className="bg-green-500 py-2 px-4 rounded-xl my-2 text-white hover:bg-green-300 active:bg-green-300 hover:text-black active:text-black"
          onClick={() => setOpenDemo((o) => !o)}
        >
          Tutorial
        </button>
        <button
          className="bg-red-500 py-2 px-4 rounded-xl my-2 text-white hover:bg-red-300 active:bg-red-300 hover:text-black active:text-black"
          onClick={logoutHandler}
        >
          Logout
        </button>
      </div>
      {openDemo && <DemoVideo demoVideo={() => setOpenDemo(false)} />}
    </>
  );
};

export default Profile;
