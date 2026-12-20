import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
// Eagerly initialise the global auth cache so the first render of any
// component that needs the current user has it available without an
// extra network round-trip.
import "./lib/authCache";
import { registerServiceWorker } from "./lib/registerServiceWorker";
import { initPwaInstallCapture } from "./lib/pwaInstallStore";

createRoot(document.getElementById("root")!).render(<App />);

// PWA: capture the install prompt early so the banner can offer
// it at a good moment, and register the service worker in
// production builds only (dev keeps plain network behaviour).
initPwaInstallCapture();
if (import.meta.env.PROD) {
  registerServiceWorker();
}
