// Entrar con correo y contraseña (usuarios de prueba). El servidor decide si lo
// ofrece (GET /auth/methods); la contraseña nunca se guarda ni se registra.
import type { Api } from "../api/client";

export const PASSWORD_WRONG = "Correo o contraseña incorrectos.";
export const PASSWORD_LIMITED = "Demasiados intentos. Espera un momento.";
export const PASSWORD_OTHER = "No se pudo entrar. Revisa tu conexión.";

/** ¿Ofrece este servidor entrar con correo? Si falla o da 404, no. */
export async function passwordLoginOffered(api: Api): Promise<boolean> {
  try {
    const { data, response } = await api.GET("/auth/methods");
    return response.ok && data?.password === true;
  } catch {
    return false;
  }
}

/** Mensaje para una respuesta fallida de POST /auth/password (0 = sin red). */
export function passwordFailureMessage(status: number): string {
  if (status === 401) return PASSWORD_WRONG;
  if (status === 429) return PASSWORD_LIMITED;
  return PASSWORD_OTHER;
}
