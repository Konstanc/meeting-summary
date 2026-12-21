import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import i18n, { initializeI18n } from "./i18n";
import { App } from "./App";

// Initialize i18n synchronously before the first render so the initial language is applied.
initializeI18n();
if (typeof document !== "undefined") {
  document.title = i18n.t("common.appName");
}

const container = document.getElementById("root");
if (container) {
  createRoot(container).render(
    <BrowserRouter>
      <App />
    </BrowserRouter>,
  );
}
