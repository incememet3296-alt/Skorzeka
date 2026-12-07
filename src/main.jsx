import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";

// Keep the installed PWA and Android WebView aligned with the latest deployed web app.
if ("serviceWorker" in navigator) {
  let refreshing = false;

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  const checkForUpdates = async () => {
    if (!("serviceWorker" in navigator) || !navigator.onLine) return;
    try {
      const registration = await navigator.serviceWorker.register("/sw.js", {
        updateViaCache: "none"
      });
      await registration.update();
    } catch (error) {
      console.warn("SKORZE AI update check:", error);
    }
  };

  window.addEventListener("load", checkForUpdates, { once: true });
  window.addEventListener("focus", checkForUpdates);
  window.addEventListener("online", checkForUpdates);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkForUpdates();
  });
  window.setInterval(checkForUpdates, 5 * 60 * 1000);
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode><App /></React.StrictMode>
);
