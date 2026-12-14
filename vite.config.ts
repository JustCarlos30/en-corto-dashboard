/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Se sirve en /app/ del mismo origen que el api (CloudFront reescribe /app/* a
// /app/index.html para los enlaces profundos). Assets y rutas cuelgan de ahí.
export default defineConfig({
  base: "/app/",
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
  },
});
