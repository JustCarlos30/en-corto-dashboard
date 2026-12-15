import { describe, expect, it, vi } from "vitest";
import { outcomeMessage, startGoogleLogin, takeLoginOutcome } from "./google";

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

  it("404 dice que no está activado", async () => {
    expect(
      await startGoogleLogin({
        fetch: async () => json({}, { status: 404 }),
        assign: vi.fn(),
      }),
    ).toBe("Entrar con Google no está activado en este consultorio.");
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

describe("takeLoginOutcome", () => {
  const at = (hash: string) => ({ hash, pathname: "/app/", search: "" });

  it("lee el resultado, limpia el hash y conserva la ruta", () => {
    const replaceState = vi.fn();
    expect(takeLoginOutcome(at("#login=ya-vinculada"), { replaceState })).toBe(
      "Esa cuenta de Google ya está vinculada a otra operadora. Usa otra cuenta.",
    );
    expect(replaceState).toHaveBeenCalledWith(null, "", "/app/");
  });

  it("no-vinculada manda a entrar con número y código", () => {
    expect(
      takeLoginOutcome(at("#login=no-vinculada"), {
        replaceState: vi.fn(),
      }),
    ).toMatch(/Entra con tu número y tu código/);
  });

  it("revisa-whatsapp con código muestra el código", () => {
    expect(
      takeLoginOutcome(at("#login=revisa-whatsapp&codigo=0427"), {
        replaceState: vi.fn(),
      }),
    ).toMatch(/código del mensaje es 0427/);
  });

  it("un hash ajeno no se toca; un resultado desconocido no muestra nada", () => {
    const replaceState = vi.fn();
    expect(takeLoginOutcome(at("#otra"), { replaceState })).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
    expect(
      takeLoginOutcome(at("#login=toString"), { replaceState }),
    ).toBeNull();
    expect(outcomeMessage("constructor")).toBeNull();
  });
});
