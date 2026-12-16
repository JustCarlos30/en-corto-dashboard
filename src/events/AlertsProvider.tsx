// Avisos de pacientes de esta sesión. Los eventos solo traen ids y no hay un
// historial guardado en el servidor: la lista vive mientras la ventana esté
// abierta (por eso la pantalla lo dice y suma lo que sigue pendiente por REST).
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { isAlertKind, type PatientAlert } from "../lib/alerts";
import { useEvents } from "./EventsProvider";

const KEPT = 50;

interface AlertsApi {
  alerts: PatientAlert[];
  unread: number;
  markAllRead: () => void;
  dismiss: (key: string) => void;
}

const AlertsContext = createContext<AlertsApi | null>(null);

export function AlertsProvider({ children }: { children: ReactNode }) {
  const { subscribe } = useEvents();
  const [alerts, setAlerts] = useState<PatientAlert[]>([]);

  useEffect(
    () =>
      subscribe((signal) => {
        if (signal.type !== "patient.alert") return;
        const { data } = signal;
        if (!("kind" in data) || !isAlertKind(data.kind)) return;
        const alert: PatientAlert = {
          key: signal.id,
          at: signal.at,
          chargeId: data.chargeId,
          kind: data.kind,
          ...(data.planId ? { planId: data.planId } : {}),
          ...("alias" in data && data.alias ? { alias: data.alias } : {}),
          ...("appointmentAt" in data && data.appointmentAt
            ? { appointmentAt: data.appointmentAt }
            : {}),
          read: false,
        };
        setAlerts((list) =>
          list.some((a) => a.key === alert.key)
            ? list
            : [alert, ...list].slice(0, KEPT),
        );
      }),
    [subscribe],
  );

  const markAllRead = useCallback(
    () =>
      setAlerts((list) =>
        list.some((a) => !a.read)
          ? list.map((a) => (a.read ? a : { ...a, read: true }))
          : list,
      ),
    [],
  );
  const dismiss = useCallback(
    (key: string) => setAlerts((list) => list.filter((a) => a.key !== key)),
    [],
  );

  const value = useMemo<AlertsApi>(
    () => ({
      alerts,
      unread: alerts.filter((a) => !a.read).length,
      markAllRead,
      dismiss,
    }),
    [alerts, markAllRead, dismiss],
  );
  return (
    <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>
  );
}

export function useAlerts(): AlertsApi {
  const value = useContext(AlertsContext);
  if (!value) throw new Error("Falta AlertsProvider");
  return value;
}
