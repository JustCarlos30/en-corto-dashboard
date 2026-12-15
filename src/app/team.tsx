// Lo que el equipo tiene entre manos, compartido por el riel, el equipo de
// arriba y el chat: los planes por aprobar (GET /plans?status=pending) y si En
// Corto está contestando (lo avisa el chat).
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { unwrap } from "../api/client";
import type { Plan } from "../api/types";
import { useLive } from "../events/EventsProvider";
import { useApi } from "./context";
import { useResource } from "./useResource";

interface TeamApi {
  pending: Plan[];
  /** null mientras carga por primera vez. */
  loaded: boolean;
  reloadPending: () => void;
  /** Ya hubo algo (un plan en cualquier estado). Una cuenta nueva: false. */
  hasHistory: boolean;
  waiting: boolean;
  setWaiting: (waiting: boolean) => void;
}

const TeamContext = createContext<TeamApi | null>(null);

export function TeamProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const [waiting, setWaiting] = useState(false);
  const plans = useResource(
    (signal) =>
      unwrap(
        api.GET("/plans", {
          params: { query: { status: "pending", limit: 20 } },
          signal,
        }),
      ),
    [api],
  );
  const any = useResource(
    (signal) =>
      unwrap(api.GET("/plans", { params: { query: { limit: 1 } }, signal })),
    [api],
  );
  useLive(
    ["plan.created", "plan.updated", "local.plans"],
    useCallback(() => {
      plans.reload();
      any.reload();
    }, [plans.reload, any.reload]),
  );
  const hasHistory = (any.data?.items.length ?? 0) > 0;
  const value = useMemo<TeamApi>(
    () => ({
      pending: plans.data?.items ?? [],
      loaded: plans.data !== undefined,
      reloadPending: plans.reload,
      hasHistory,
      waiting,
      setWaiting,
    }),
    [plans.data, plans.reload, hasHistory, waiting],
  );
  return <TeamContext.Provider value={value}>{children}</TeamContext.Provider>;
}

export function useTeam(): TeamApi {
  const value = useContext(TeamContext);
  if (!value) throw new Error("Falta TeamProvider");
  return value;
}
