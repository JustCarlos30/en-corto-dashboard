import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Layout } from "./app/Layout";
import { ToastProvider } from "./app/toasts";
import { useAuth } from "./auth/AuthProvider";
import { Login } from "./auth/Login";
import { ErrorState, Loading } from "./components/ui";
import { AlertsProvider } from "./events/AlertsProvider";
import { EventsProvider } from "./events/EventsProvider";
import { YaCayo } from "./events/YaCayo";
import { OnboardingChat } from "./onboarding/OnboardingChat";
import { Ajustes } from "./views/Ajustes";
import { Alma } from "./views/Alma";
import { Apariencia } from "./views/Apariencia";
import { Avisos } from "./views/Avisos";
import { Bienvenida } from "./views/Bienvenida";
import { Chat } from "./views/Chat";
import { CobroDetalle, Cobros } from "./views/Cobros";
import { Conectores } from "./views/Conectores";
import { Contenido } from "./views/Contenido";
import { Equipo } from "./views/Equipo";
import { Feed } from "./views/Feed";
import { Finanzas } from "./views/Finanzas";
import { Historial } from "./views/Historial";
import { Hoy } from "./views/Hoy";
import { Listo } from "./views/Listo";
import { Mas } from "./views/Mas";
import { Nuevo } from "./views/Nuevo";
import { PacienteDetalle, Pacientes } from "./views/Pacientes";
import { Pagos } from "./views/Pagos";
import { Planes } from "./views/Planes";

/** Prefijo del router: el `base` de Vite sin la barra final ("/app/" → "/app"). */
export function routerBasename(base: string): string {
  return base.replace(/\/+$/, "");
}

export function App() {
  const { state, retry } = useAuth();
  if (state.status === "booting") {
    return (
      <main className="auth">
        <Loading label="Abriendo En Corto" />
      </main>
    );
  }
  if (state.status === "offline") {
    return (
      <main className="auth">
        <ErrorState error={new Error(state.message)} onRetry={retry} />
      </main>
    );
  }
  if (state.status === "anon") return <Login notice={state.notice} />;
  if (state.status === "signup") return <OnboardingChat />;

  return (
    <ToastProvider>
      <EventsProvider>
        <AlertsProvider>
          <BrowserRouter basename={routerBasename(import.meta.env.BASE_URL)}>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<Chat />} />
                <Route path="chat" element={<Chat />} />
                <Route path="feed" element={<Feed />} />
                <Route path="finanzas" element={<Finanzas />} />
                <Route path="conectores" element={<Conectores />} />
                <Route path="contenido" element={<Contenido />} />
                <Route path="apariencia" element={<Apariencia />} />
                <Route path="mas" element={<Mas />} />
                <Route path="historial" element={<Historial />} />
                <Route path="bienvenida" element={<Bienvenida />} />
                <Route path="agenda" element={<Hoy />} />
                <Route path="nuevo" element={<Nuevo />} />
                <Route path="planes" element={<Planes />} />
                <Route path="cobros" element={<Cobros />} />
                <Route path="cobros/:id" element={<CobroDetalle />} />
                <Route path="pagos" element={<Pagos />} />
                <Route path="pacientes" element={<Pacientes />} />
                <Route path="pacientes/:id" element={<PacienteDetalle />} />
                <Route path="avisos" element={<Avisos />} />
                <Route path="equipo" element={<Equipo />} />
                <Route path="alma" element={<Alma />} />
                <Route path="listo" element={<Listo />} />
                <Route path="ajustes" element={<Ajustes />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
          <YaCayo />
        </AlertsProvider>
      </EventsProvider>
    </ToastProvider>
  );
}
