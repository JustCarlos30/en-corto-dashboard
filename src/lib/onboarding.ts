// La bienvenida sale una sola vez por cuenta, después del alta: primero
// «Conecta tus herramientas» y luego «Listo, Mariana.», en la misma ruta. Dos
// marcas en localStorage (sobreviven a recargas y a cerrar la pestaña): «acaba
// de darse de alta» y, por operadora, «ya la vio».

/** «Conecta tus herramientas»; la vuelta de Google regresa aquí. */
export const WELCOME_PATH = "/bienvenida";
/** «Listo, Mariana.» */
export const LISTO_PATH = "/bienvenida/listo";

const PENDING_KEY = "encorto.onboarding";
const seenKey = (operatorId: string) => `encorto.bienvenida.${operatorId}`;

/** Al confirmar el alta. */
export function markOnboarding(): void {
  try {
    localStorage.setItem(PENDING_KEY, "1");
  } catch {
    // sin almacenamiento: simplemente no se la lleva
  }
}

/** La bienvenida ya se mostró a esta operadora. */
export function markWelcomed(operatorId: string): void {
  try {
    localStorage.setItem(seenKey(operatorId), "1");
  } catch {
    // sin almacenamiento
  }
}

/**
 * true una sola vez después del alta, y nunca si esta operadora ya vio la
 * bienvenida. Consume la marca de alta.
 */
export function takeOnboarding(operatorId: string): boolean {
  try {
    const pending = localStorage.getItem(PENDING_KEY) === "1";
    if (!pending) return false;
    localStorage.removeItem(PENDING_KEY);
    if (localStorage.getItem(seenKey(operatorId)) === "1") return false;
    markWelcomed(operatorId);
    return true;
  } catch {
    return false;
  }
}
