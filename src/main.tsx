import "@fontsource/bricolage-grotesque/600.css";
import "@fontsource/hanken-grotesk/400.css";
import "@fontsource/hanken-grotesk/600.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { TokenStore } from "./api/tokens";
import { RuntimeContext } from "./app/context";
import { createRuntime } from "./app/runtime";
import { AuthProvider } from "./auth/AuthProvider";
import { landingStorage, sendVisitorToLanding } from "./auth/landingGate";
import { relayConnectionToOpener } from "./lib/calendarConnect";
import { applyTheme, loadThemePref } from "./lib/theme";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("No existe #root en index.html");
const root: HTMLElement = rootEl;

// El tema guardado se pinta antes de la primera pantalla (también el login).
applyTheme(loadThemePref());

// Ventana emergente de la conexión con Google: le pasa la vuelta a quien la
// abrió (que guarda el binding) y se cierra, sin arrancar otra app.
if (relayConnectionToOpener()) {
  root.textContent = "Listo. Ya puedes cerrar esta ventana.";
} else if (!visitorGoesToLanding()) {
  start();
}

// Quien llega a /app/ sin sesión y sin pasar por la landing la ve primero
// (solo en api.en-corto.com; ver auth/landingGate.ts).
function visitorGoesToLanding(): boolean {
  return sendVisitorToLanding({
    location: window.location,
    history: window.history,
    referrer: document.referrer,
    storage: landingStorage(),
    hasSession: new TokenStore().hasSession(),
    replace: (url) => window.location.replace(url),
  });
}

function start() {
  createRuntime().then((runtime) => {
    createRoot(root).render(
      <StrictMode>
        <RuntimeContext.Provider value={runtime}>
          <AuthProvider>
            <App />
          </AuthProvider>
        </RuntimeContext.Provider>
      </StrictMode>,
    );
  });
}
