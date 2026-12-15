import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import {
  clearPending,
  completeErrorMessage,
  connectErrorMessage,
  loadPending,
  POPUP_MESSAGE,
  parseConnectionHash,
  readPopupMessage,
  relayConnectionToOpener,
  savePending,
  takeConnectionReturn,
} from "./calendarConnect";

const S = "s".repeat(43);
const T = "t".repeat(43);
const B = "b".repeat(43);

afterEach(() => {
  sessionStorage.clear();
});

describe("vuelta de Google", () => {
  it("lee autorizado con state y ticket", () => {
    expect(
      parseConnectionHash(
        `#conexion=autorizado&proveedor=google-calendar&state=${S}&ticket=${T}`,
      ),
    ).toEqual({
      outcome: "autorizado",
      provider: "google-calendar",
      state: S,
      ticket: T,
    });
  });

  it("cancelado y vencido no llevan state ni ticket", () => {
    expect(
      parseConnectionHash("#conexion=cancelado&proveedor=google-calendar"),
    ).toEqual({ outcome: "cancelado", provider: "google-calendar" });
    expect(
      parseConnectionHash(
        `#conexion=vencido&proveedor=google-calendar&state=${S}`,
      ),
    ).toEqual({ outcome: "vencido", provider: "google-calendar" });
  });

  it("un autorizado sin ticket válido cuenta como vencido", () => {
    expect(
      parseConnectionHash(
        `#conexion=autorizado&proveedor=google-calendar&state=${S}`,
      )?.outcome,
    ).toBe("vencido");
  });

  it("ignora hashes ajenos o resultados raros", () => {
    expect(parseConnectionHash("#login=sin-vincular")).toBeNull();
    expect(parseConnectionHash("#conexion=hackeado&proveedor=x")).toBeNull();
    expect(
      parseConnectionHash("#conexion=cancelado&proveedor=../x"),
    ).toBeNull();
    expect(parseConnectionHash("")).toBeNull();
  });

  it("limpia el hash al leerlo y no toca uno ajeno", () => {
    const replaceState = vi.fn();
    const found = takeConnectionReturn(
      {
        hash: "#conexion=cancelado&proveedor=google-calendar",
        pathname: "/app/",
        search: "?x=1",
      },
      { replaceState },
    );
    expect(found?.outcome).toBe("cancelado");
    expect(replaceState).toHaveBeenCalledWith(null, "", "/app/?x=1");
    replaceState.mockClear();
    expect(
      takeConnectionReturn(
        { hash: "#otra-cosa", pathname: "/app/", search: "" },
        { replaceState },
      ),
    ).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe("ventana emergente", () => {
  const win = (hash: string, opener: unknown) =>
    ({
      opener,
      location: {
        hash,
        origin: "https://x.test",
        pathname: "/app/",
        search: "",
      },
      history: { replaceState: vi.fn() },
      close: vi.fn(),
    }) as unknown as Window;

  it("le pasa la vuelta a quien la abrió, solo a su origen, y se cierra", () => {
    const postMessage = vi.fn();
    const w = win(
      `#conexion=autorizado&proveedor=google-calendar&state=${S}&ticket=${T}`,
      { postMessage },
    );
    expect(relayConnectionToOpener(w)).toBe(true);
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: POPUP_MESSAGE,
        outcome: "autorizado",
        provider: "google-calendar",
        state: S,
        ticket: T,
      },
      "https://x.test",
    );
    expect(w.close).toHaveBeenCalled();
  });

  it("sin quien la abrió, o sin vuelta, no hace nada", () => {
    expect(
      relayConnectionToOpener(
        win("#conexion=cancelado&proveedor=google-calendar", null),
      ),
    ).toBe(false);
    expect(relayConnectionToOpener(win("", { postMessage: vi.fn() }))).toBe(
      false,
    );
  });

  it("valida origen, ventana y forma del mensaje", () => {
    const source = {};
    const expected = { origin: "https://x.test", source };
    const data = {
      type: POPUP_MESSAGE,
      outcome: "autorizado",
      provider: "google-calendar",
      state: S,
      ticket: T,
    };
    expect(
      readPopupMessage(
        { origin: "https://x.test", source, data } as never,
        expected,
      )?.state,
    ).toBe(S);
    expect(
      readPopupMessage(
        { origin: "https://malo.test", source, data } as never,
        expected,
      ),
    ).toBeNull();
    expect(
      readPopupMessage(
        { origin: "https://x.test", source: {}, data } as never,
        expected,
      ),
    ).toBeNull();
    expect(
      readPopupMessage(
        {
          origin: "https://x.test",
          source,
          data: { ...data, type: "otro" },
        } as never,
        expected,
      ),
    ).toBeNull();
  });
});

describe("solicitud en curso", () => {
  it("guarda el binding en sessionStorage y lo devuelve mientras no venza", () => {
    savePending({
      provider: "google-calendar",
      binding: B,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      from: "/listo",
    });
    expect(loadPending()?.binding).toBe(B);
    expect(loadPending()?.from).toBe("/listo");
    clearPending();
    expect(loadPending()).toBeNull();
  });

  it("una solicitud vencida o dañada no sirve", () => {
    savePending({
      provider: "google-calendar",
      binding: B,
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      from: "/ajustes",
    });
    expect(loadPending()).toBeNull();
    sessionStorage.setItem("encorto.calendar.pending", "{no es json");
    expect(loadPending()).toBeNull();
  });
});

describe("mensajes de error", () => {
  const err = (status: number) =>
    new ApiError("unavailable", "texto del servidor", status);

  it.each([
    [400, /incompleta/],
    [401, /sesión terminó/],
    [404, /no existe/],
    [409, /ya estaba conectado/i],
    [422, /venció/],
    [501, /no están activadas|todavía no están activadas/],
    [503, /Google no confirmó/],
  ])("complete %i dice algo específico", (status, pattern) => {
    expect(completeErrorMessage(err(status)).text).toMatch(pattern);
  });

  it("connect distingue ya conectado, no activado y no disponible", () => {
    expect(connectErrorMessage(err(409)).tone).toBe("info");
    expect(connectErrorMessage(err(501)).text).toMatch(/activadas/);
    expect(connectErrorMessage(err(503)).text).toMatch(/Intenta en un momento/);
  });
});
