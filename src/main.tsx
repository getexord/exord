import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./i18n";
import "./styles/index.css";

if (import.meta.env.DEV) {
  document.addEventListener("securitypolicyviolation", (e) => {
    console.error(
      "CSP Violation:",
      e.blockedURI,
      e.violatedDirective,
      e.effectiveDirective
    );
  });
}

// Prevent default browser/WebView context menu globally
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
