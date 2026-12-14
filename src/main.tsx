import "@fontsource/bricolage-grotesque/600.css";
import "@fontsource/hanken-grotesk/400.css";
import "@fontsource/hanken-grotesk/600.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { RuntimeContext } from "./app/context";
import { createRuntime } from "./app/runtime";
import { AuthProvider } from "./auth/AuthProvider";

const root = document.getElementById("root");
if (!root) throw new Error("No existe #root en index.html");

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
