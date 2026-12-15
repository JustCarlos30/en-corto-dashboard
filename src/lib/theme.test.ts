import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  loadThemePref,
  parseThemePref,
  resolveScheme,
  saveThemePref,
  THEME_KEY,
} from "./theme";

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe("Apariencia", () => {
  it("lo desconocido o vacío es «el del sistema»", () => {
    expect(parseThemePref("light")).toBe("light");
    expect(parseThemePref("dark")).toBe("dark");
    expect(parseThemePref(null)).toBe("system");
    expect(parseThemePref("rosa")).toBe("system");
  });

  it("el del sistema sigue al sistema; sin dato, oscuro", () => {
    expect(resolveScheme("system", true)).toBe("light");
    expect(resolveScheme("system", false)).toBe("dark");
    expect(resolveScheme("system", undefined)).toBe("dark");
    expect(resolveScheme("dark", true)).toBe("dark");
    expect(resolveScheme("light", false)).toBe("light");
  });

  it("se guarda en este navegador y se vuelve a leer", () => {
    saveThemePref("light");
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
    expect(loadThemePref()).toBe("light");
  });

  it("sin almacenamiento no truena: vale para esta visita", () => {
    const broken = {
      getItem: vi.fn(() => {
        throw new Error("bloqueado");
      }),
      setItem: vi.fn(() => {
        throw new Error("bloqueado");
      }),
    };
    expect(() => saveThemePref("dark", broken)).not.toThrow();
    expect(loadThemePref(broken)).toBe("system");
  });

  it("pinta la paleta en <html>", () => {
    expect(applyTheme("light")).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(applyTheme("dark")).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
