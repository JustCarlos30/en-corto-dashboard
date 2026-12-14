import { createContext, useContext } from "react";
import type { Api } from "../api/client";
import type { Runtime } from "./runtime";

export const RuntimeContext = createContext<Runtime | null>(null);

export function useRuntime(): Runtime {
  const runtime = useContext(RuntimeContext);
  if (!runtime) throw new Error("Falta RuntimeContext");
  return runtime;
}

export function useApi(): Api {
  return useRuntime().api;
}
