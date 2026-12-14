import { describe, expect, it } from "vitest";
import { resolveApiConfig } from "./config";

describe("resolveApiConfig", () => {
  it("en producción sin variables no usa el simulador (mismo origen, cookie)", () => {
    expect(resolveApiConfig({ DEV: false })).toEqual({ url: "", mock: false });
    expect(
      resolveApiConfig({ DEV: false, VITE_API_URL: "  ", VITE_API_MOCK: "" }),
    ).toEqual({ url: "", mock: false });
  });

  it("en producción el simulador solo se enciende con VITE_API_MOCK=1", () => {
    expect(resolveApiConfig({ DEV: false, VITE_API_MOCK: "1" }).mock).toBe(
      true,
    );
    expect(resolveApiConfig({ DEV: false, VITE_API_MOCK: "true" }).mock).toBe(
      false,
    );
  });

  it("en desarrollo sin VITE_API_URL usa el simulador salvo VITE_API_MOCK=0", () => {
    expect(resolveApiConfig({ DEV: true }).mock).toBe(true);
    expect(resolveApiConfig({ DEV: true, VITE_API_MOCK: "0" }).mock).toBe(
      false,
    );
  });

  it("con VITE_API_URL no usa el simulador y normaliza la barra final", () => {
    expect(
      resolveApiConfig({ DEV: true, VITE_API_URL: "https://api.example.com/" }),
    ).toEqual({ url: "https://api.example.com", mock: false });
  });
});
