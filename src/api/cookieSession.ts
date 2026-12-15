// Cerrar la sesión del panel (cookie). La cookie es HttpOnly: solo la borra el
// servidor, con POST /auth/logout (sin /v1, que es del panel). El
// POST /v1/auth/logout del contrato responde 204 pero no toca la cookie.
import { ApiError } from "./client";

export function createCookieLogout(
  origin: string,
  transport?: typeof fetch,
): () => Promise<void> {
  return async () => {
    const send = transport ?? ((...args) => globalThis.fetch(...args));
    let res: Response;
    try {
      res = await send(`${origin}/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
    } catch {
      throw new ApiError(
        "network",
        "Sin conexión con En Corto: no pude cerrar tu sesión. Intenta de nuevo.",
        0,
      );
    }
    // 401: la cookie ya no valía, la sesión ya estaba cerrada.
    if (res.ok || res.status === 401) return;
    throw new ApiError(
      "unavailable",
      "No pude cerrar tu sesión. Intenta de nuevo.",
      res.status,
    );
  };
}
