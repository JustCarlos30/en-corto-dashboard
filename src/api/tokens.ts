// Dónde viven los tokens del modo bearer.
//
// - Access token (15 min): solo en memoria.
// - Refresh token (30 días, rota en cada uso): en memoria y en sessionStorage,
//   para que recargar la pestaña no pida otro código. sessionStorage muere al
//   cerrar la pestaña y no se comparte entre pestañas.
//
// Compromiso aceptado (XSS): cualquier script que corra en este origen puede
// leer sessionStorage y llevarse el refresh token. Lo mitigamos con: CSP sin
// scripts de terceros, cero `dangerouslySetInnerHTML`, rotación en cada uso
// (si el atacante y la app usan el mismo refresh, el backend revoca toda la
// familia) y «Cerrar sesión» / revocar sesiones en Ajustes. La alternativa sin
// este riesgo es servir el dashboard en el origen del api y usar la cookie
// HttpOnly del panel (modo cookie), que no toca JavaScript.
import type { Scope, TokenPair } from "./types";

const KEY = "encorto.session";

interface Persisted {
  refreshToken: string;
  refreshExpiresAt: string;
  scope: Scope;
}

function defaultStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export class TokenStore {
  private accessToken: string | null = null;
  private accessExpiresAt = 0;
  private persisted: Persisted | null = null;

  constructor(private readonly storage: Storage | null = defaultStorage()) {
    this.persisted = this.read();
  }

  get access(): string | null {
    return this.accessToken;
  }

  get accessExpiry(): number {
    return this.accessExpiresAt;
  }

  get refresh(): string | null {
    return this.persisted?.refreshToken ?? null;
  }

  get scope(): Scope | null {
    return this.persisted?.scope ?? null;
  }

  hasSession(): boolean {
    return this.persisted !== null;
  }

  set(pair: TokenPair): void {
    this.accessToken = pair.accessToken;
    this.accessExpiresAt = new Date(pair.accessExpiresAt).getTime();
    this.persisted = {
      refreshToken: pair.refreshToken,
      refreshExpiresAt: pair.refreshExpiresAt,
      scope: pair.scope,
    };
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.persisted));
    } catch {
      // Sin almacenamiento (modo privado): la sesión dura lo que la pestaña.
    }
  }

  clear(): void {
    this.accessToken = null;
    this.accessExpiresAt = 0;
    this.persisted = null;
    try {
      this.storage?.removeItem(KEY);
    } catch {
      // Nada que limpiar.
    }
  }

  private read(): Persisted | null {
    try {
      const raw = this.storage?.getItem(KEY);
      if (!raw) return null;
      const value = JSON.parse(raw) as Partial<Persisted>;
      if (
        typeof value.refreshToken !== "string" ||
        typeof value.refreshExpiresAt !== "string" ||
        (value.scope !== "signup" && value.scope !== "operator")
      ) {
        return null;
      }
      if (new Date(value.refreshExpiresAt).getTime() <= Date.now()) return null;
      return value as Persisted;
    } catch {
      return null;
    }
  }
}
