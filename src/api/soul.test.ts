import { afterEach, describe, expect, it } from "vitest";
import { createApi, unwrap } from "./client";
import { DEMO_CODE, DEMO_PHONE, emptySeed, seed } from "./mock/seed";
import { createMockBackend, type MockBackend } from "./mock/server";

const BASE = "https://api.test/v1";
let backend: MockBackend | null = null;
afterEach(() => {
  backend?.stop();
  backend = null;
});

async function client(phone = DEMO_PHONE) {
  const b = createMockBackend({ payEveryMs: 0, replyDelayMs: 0 });
  backend = b;
  const post = (path: string, body: unknown) =>
    b.fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  await post("/auth/otp", { phone });
  const login = await post("/auth/otp/verify", { phone, code: DEMO_CODE });
  const { accessToken } = (await login.json()) as { accessToken: string };
  const api = createApi(BASE, (req) => {
    req.headers.set("authorization", `Bearer ${accessToken}`);
    return b.fetch(req);
  });
  return { api };
}

describe("cliente de /soul contra el simulador", () => {
  it("Mariana trae su alma; PUT reemplaza y GET lo devuelve", async () => {
    const { api } = await client();
    const first = await unwrap(api.GET("/soul"));
    expect(first).toMatchObject({ voice: "cercana", treatment: "tu" });
    expect(first.introduction).toMatch(/Nutrición Lozano/);
    expect(first.rules.split("\n")).toHaveLength(2);
    expect(first.updatedAt).not.toBeNull();

    const saved = await unwrap(
      api.PUT("/soul", {
        body: {
          voice: "formal",
          treatment: "usted",
          introduction: "",
          rules: "",
        },
      }),
    );
    expect(saved).toMatchObject({
      voice: "formal",
      treatment: "usted",
      rules: "",
    });
    expect(await unwrap(api.GET("/soul"))).toEqual(saved);
  });

  it("una cuenta nueva empieza con los valores por omisión y updatedAt null", () => {
    const me = seed().me;
    expect(emptySeed(me).soul).toEqual({
      voice: "cercana",
      treatment: "tu",
      introduction: "",
      rules: "",
      updatedAt: null,
    });
  });

  it("rechaza con 400 lo que pasa de largo o no es válido", async () => {
    const { api } = await client();
    const long = await api.PUT("/soul", {
      body: {
        voice: "cercana",
        treatment: "tu",
        introduction: "a".repeat(161),
        rules: "",
      },
    });
    expect(long.response.status).toBe(400);
    await expect(
      unwrap(
        api.PUT("/soul", {
          body: {
            voice: "cercana",
            treatment: "tu",
            introduction: "",
            rules: "b".repeat(601),
          },
        }),
      ),
    ).rejects.toMatchObject({ status: 400, code: "bad_request" });
    const bad = await api.PUT("/soul", {
      // @ts-expect-error: voz fuera del contrato, a propósito.
      body: { voice: "gritona", treatment: "tu", introduction: "", rules: "" },
    });
    expect(bad.response.status).toBe(400);
  });
});
