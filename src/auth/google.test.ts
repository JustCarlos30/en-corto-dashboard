import { describe, expect, it, vi } from "vitest";
import {
  exchangeFailureMessage,
  startGoogleLogin,
  takeLoginReturn,
} from "./google";

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
    ...init,
  });

describe("startGoogleLogin", () => {
  it("manda { return: 'app' } al mismo origen y navega a Google", async () => {
    const fetch = vi.fn(async () =>
      json({ url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" }),
    );
    const assign = vi.fn();
    expect(await startGoogleLogin({ fetch, assign })).toBeNull();
    expect(fetch).toHaveBeenCalledWith("/login/start", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ return: "app" }),
    });
    expect(assign).toHaveBeenCalledWith(
      "https://accounts.google.com/o/oauth2/v2/auth?state=x",
    );
  });

  it("429 usa retry-after (o un minuto) y no navega", async () => {
    const assign = vi.fn();
    const limited = (headers: Record<string, string>) =>
      startGoogleLogin({
        fetch: async () => json({}, { status: 429, headers }),
        assign,
      });
    expect(await limited({ "retry-after": "30" })).toBe(
      "Demasiados intentos. Espera 30 segundos y vuelve a intentarlo.",
    );
    expect(await limited({})).toBe(
      "Demasiados intentos. Espera un minuto y vuelve a intentarlo.",
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it("404 o 501 dicen que no está disponible", async () => {
    for (const status of [404, 501])
      expect(
        await startGoogleLogin({
          fetch: async () => json({}, { status }),
          assign: vi.fn(),
        }),
      ).toBe(
        "Entrar con Google no está disponible en este servidor por ahora.",
      );
  });

  it("errores, red caída o una URL ajena a Google no navegan", async () => {
    const assign = vi.fn();
    const failure = "No pudimos conectar con Google. Vuelve a intentarlo.";
    for (const fetch of [
      async () => json({}, { status: 500 }),
      async () => json({ url: "https://evil.example/" }),
      async () => json({}),
      async () => {
        throw new TypeError("offline");
      },
    ])
      expect(await startGoogleLogin({ fetch, assign })).toBe(failure);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("takeLoginReturn", () => {
  const at = (hash: string) => ({ hash, pathname: "/app/", search: "" });
  const CODE = "A".repeat(43);

  it("con #login=ok&code=… devuelve el código y limpia el hash", () => {
    const replaceState = vi.fn();
    expect(
      takeLoginReturn(at(`#login=ok&code=${CODE}`), { replaceState }),
    ).toEqual({ kind: "code", code: CODE });
    expect(replaceState).toHaveBeenCalledWith(null, "", "/app/");
  });

  it.each([
    ["no-vinculada", /no tiene acceso a En Corto/],
    ["sin-verificar", /correo de Google no está verificado/],
    ["vencido", /Se venció el intento\. Entra de nuevo\./],
    ["error", /Google no completó/],
    ["limite", /Demasiados intentos/],
    ["algo-nuevo", /Google no completó/],
    ["constructor", /Google no completó/],
  ])("#login=%s muestra su mensaje y limpia el hash", (outcome, text) => {
    const replaceState = vi.fn();
    const back = takeLoginReturn(at(`#login=${outcome}`), { replaceState });
    expect(back?.kind).toBe("outcome");
    expect(back && "message" in back ? back.message : "").toMatch(text);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/app/");
  });

  it("ok sin código válido no canjea nada", () => {
    const back = takeLoginReturn(at("#login=ok&code=corto"), {
      replaceState: vi.fn(),
    });
    expect(back).toBeNull();
    expect(
      takeLoginReturn(at("#login=ok"), { replaceState: vi.fn() })?.kind,
    ).toBe("outcome");
  });

  it("un hash ajeno no se toca", () => {
    const replaceState = vi.fn();
    expect(takeLoginReturn(at("#otra"), { replaceState })).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe("exchangeFailureMessage", () => {
  it("un mensaje claro por cada falla", () => {
    expect(exchangeFailureMessage(401)).toBe(
      "Se venció el intento. Entra de nuevo.",
    );
    expect(exchangeFailureMessage(429, 20)).toBe(
      "Demasiados intentos. Espera 20 segundos y vuelve a intentarlo.",
    );
    expect(exchangeFailureMessage(429)).toMatch(/un minuto/);
    expect(exchangeFailureMessage(501)).toMatch(/no está disponible/);
    expect(exchangeFailureMessage(0)).toMatch(/Revisa tu internet/);
    expect(exchangeFailureMessage(500)).toMatch(/Algo falló/);
  });
});
