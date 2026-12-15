import { useEffect } from "react";

const SUFFIX = "En Corto";

/** Título de la pestaña por pantalla: «Hoy · En Corto». */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · ${SUFFIX}` : SUFFIX;
  }, [title]);
}
