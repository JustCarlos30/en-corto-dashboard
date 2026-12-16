import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type GateEnv,
  LANDING_URL,
  PANEL_HOST,
  SAW_LANDING_KEY,
  sendVisitorToLanding,
} from "./landingGate";

afterEach(() => {
  localStorage.clear();
});

function gate(
  overrides: Partial<Omit<GateEnv, "location">> & {
    hostname?: string;
    pathname?: string;
    search?: string;
    hash?: string;
  } = {},
) {
  const {
    hostname = PANEL_HOST,
    pathname = "/app/",
    search = "",
    hash = "",
    ...rest
  } = overrides;
  const replace = vi.fn();
  const replaceState = vi.fn();
  const sent = sendVisitorToLanding({
    location: { hostname, pathname, search, hash },
    history: { replaceState },
    referrer: "",
    storage: localStorage,
    hasSession: false,
    replace,
    ...rest,
  });
  return { sent, replace, replaceState };
}

describe("visitantes a la landing", () => {
  it("sin sesión, sin parámetros y sin referrer, va a la landing", () => {
    const { sent, replace } = gate();
    expect(sent).toBe(true);
    expect(replace).toHaveBeenCalledWith(LANDING_URL);
  });

  it("con sesión guardada no rebota", () => {
    const { sent, replace } = gate({ hasSession: true });
    expect(sent).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it.each([
    [`#login=ok&code=${"a".repeat(43)}`, ""],
    ["#login=no-vinculada", ""],
    ["#login=vencido", ""],
    ["#conexion=ok", ""],
    ["", "?code=abc&state=xyz"],
    ["", "?error=access_denied"],
  ])("a media entrada (hash %s, query %s) no rebota", (hash, search) => {
    const { sent, replace } = gate({ hash, search });
    expect(sent).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it("con ?entrar=1 no rebota, guarda la marca y quita el parámetro", () => {
    const { sent, replace, replaceState } = gate({
      search: "?entrar=1&x=2",
      hash: "#algo",
    });
    expect(sent).toBe(false);
    expect(replace).not.toHaveBeenCalled();
    expect(localStorage.getItem(SAW_LANDING_KEY)).toBe("1");
    expect(replaceState).toHaveBeenCalledWith(null, "", "/app/?x=2#algo");
  });

  it("con ?entrar=1 solo, la URL queda limpia", () => {
    const { replaceState } = gate({ search: "?entrar=1" });
    expect(replaceState).toHaveBeenCalledWith(null, "", "/app/");
  });

  it("sin almacenamiento, ?entrar=1 no rebota y se queda en la URL", () => {
    const { sent, replaceState } = gate({
      search: "?entrar=1",
      storage: null,
    });
    expect(sent).toBe(false);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it.each([
    "https://en-corto.com/",
    "https://en-corto.com",
    "https://www.en-corto.com/#precio",
  ])("viniendo de la landing (%s) no rebota y guarda la marca", (referrer) => {
    const { sent, replace } = gate({ referrer });
    expect(sent).toBe(false);
    expect(replace).not.toHaveBeenCalled();
    expect(localStorage.getItem(SAW_LANDING_KEY)).toBe("1");
  });

  it("un referrer que solo se parece a la landing sí rebota", () => {
    const { sent } = gate({ referrer: "https://en-corto.com.ejemplo.test/" });
    expect(sent).toBe(true);
  });

  it("con la marca ya guardada (recarga, otra visita) no rebota", () => {
    localStorage.setItem(SAW_LANDING_KEY, "1");
    const { sent, replace } = gate();
    expect(sent).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it("si leer el almacenamiento falla, no truena", () => {
    const broken = {
      getItem: () => {
        throw new Error("bloqueado");
      },
      setItem: () => {
        throw new Error("bloqueado");
      },
    } as unknown as Storage;
    expect(gate({ storage: broken }).sent).toBe(true);
    expect(gate({ storage: broken, search: "?entrar=1" }).sent).toBe(false);
  });

  it.each(["localhost", "127.0.0.1", "en-corto.com", "staging.en-corto.com"])(
    "fuera de producción (%s) nunca rebota",
    (hostname) => {
      const { sent, replace } = gate({ hostname });
      expect(sent).toBe(false);
      expect(replace).not.toHaveBeenCalled();
    },
  );
});
