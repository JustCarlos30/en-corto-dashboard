// «Deja lista tu cuenta»: después del alta se lleva a la profesional una sola
// vez a /listo. La marca vive en sessionStorage y se consume al leerla.
const KEY = "encorto.onboarding";

export function markOnboarding(): void {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // sin almacenamiento: simplemente no se la lleva
  }
}

/** true una sola vez después del alta. */
export function takeOnboarding(): boolean {
  try {
    const pending = sessionStorage.getItem(KEY) === "1";
    if (pending) sessionStorage.removeItem(KEY);
    return pending;
  } catch {
    return false;
  }
}
