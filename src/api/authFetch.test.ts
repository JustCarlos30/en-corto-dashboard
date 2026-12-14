import { describe, expect, it, vi } from "vitest";
import { createAuthClient } from "./authFetch";
import { createApi, unwrap } from "./client";
import { DEMO_CODE, DEMO_PHONE } from "./mock/seed";
import { createMockBackend } from "./mock/server";
import { TokenStore } from "./tokens";
import type { TokenPair } from "./types";

const BASE = "https://api.test/v1";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, v),
  };
}

const tok = (c: string) => c.repeat(43);

function pair(access: string, refresh: string, ttlMs = 15 * 60_000): TokenPair {
  return {
    accessToken: tok(access),
    accessExpiresAt: new Date(Date.now() + ttlMs).toISOString(),
    refreshToken: tok(refresh),
    refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    scope: "operator",
  };
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Servidor falso mínimo: valida el bearer y rota refresh tokens una vez. */
function fakeServer(initial: TokenPair) {
  let valid = initial.accessToken;
  const used = new Set<string>();
  let current = initial.refreshToken;
  let n = 0;
  const calls: Array<{ path: string; auth: string | null }> = [];
  const fetch = vi.fn(async (input: Request | string, init?: RequestInit) => {
    const req = new Request(input, init);
    const path = new URL(req.url).pathname.replace("/v1", "");
    calls.push({ path, auth: req.headers.get("authorization") });
    if (path === "/auth/refresh") {
      const { refreshToken } = (await req.json()) as { refreshToken: string };
      if (used.has(refreshToken) || refreshToken !== current)
        return json(401, { error: { code: "unauthorized", message: "x" } });
      used.add(refreshToken);
      n += 1;
      const next = pair(
        String.fromCharCode(97 + n),
        String.fromCharCode(107 + n),
      );
      valid = next.accessToken;
      current = next.refreshToken;
      return json(200, next);
    }
    if (req.headers.get("authorization") !== `Bearer ${valid}`) {
      return json(401, { error: { code: "unauthorized", message: "x" } });
    }
    return json(200, { ok: true, path });
  });
  return {
    fetch,
    calls,
    expireAccess: () => {
      valid = "otro";
    },
    refreshCount: () => calls.filter((c) => c.path === "/auth/refresh").length,
  };
}

describe("cliente con sesión (bearer)", () => {
  it("manda el bearer y no lo manda a las rutas públicas", async () => {
    const tokens = new TokenStore(memoryStorage());
    tokens.set(pair("a", "k"));
    const server = fakeServer(pair("a", "k"));
    const client = createAuthClient({
      baseUrl: BASE,
      tokens,
      fetch: server.fetch as typeof fetch,
    });
    await client.fetch(`${BASE}/me`);
    await client.fetch(`${BASE}/auth/otp`, { method: "POST", body: "{}" });
    expect(server.calls[0]).toEqual({
      path: "/me",
      auth: `Bearer ${tok("a")}`,
    });
    expect(server.calls[1]).toEqual({ path: "/auth/otp", auth: null });
  });

  it("ante un 401 rota el refresh una vez y reintenta con el access nuevo", async () => {
    const tokens = new TokenStore(memoryStorage());
    tokens.set(pair("a", "k"));
    const server = fakeServer(pair("a", "k"));
    const client = createAuthClient({
      baseUrl: BASE,
      tokens,
      fetch: server.fetch as typeof fetch,
    });
    server.expireAccess();
    const res = await client.fetch(`${BASE}/charges`, {
      method: "POST",
      body: JSON.stringify({ x: 1 }),
    });
    expect(res.status).toBe(200);
    expect(server.refreshCount()).toBe(1);
    expect(tokens.access).toBe(tok("b"));
    expect(tokens.refresh).toBe(tok("l"));
    expect(server.calls.at(-1)?.auth).toBe(`Bearer ${tok("b")}`);
  });

  it("varias peticiones con 401 a la vez comparten un solo refresh", async () => {
    const tokens = new TokenStore(memoryStorage());
    tokens.set(pair("a", "k"));
    const server = fakeServer(pair("a", "k"));
    const client = createAuthClient({
      baseUrl: BASE,
      tokens,
      fetch: server.fetch as typeof fetch,
    });
    server.expireAccess();
    const results = await Promise.all(
      [1, 2, 3].map(() => client.fetch(`${BASE}/me`)),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(server.refreshCount()).toBe(1);
  });

  it("refresca antes de que venza el access", async () => {
    const tokens = new TokenStore(memoryStorage());
    const start = pair("a", "k", 10_000); // vence en 10 s, menos que el margen de 30 s
    tokens.set(start);
    const server = fakeServer(start);
    const client = createAuthClient({
      baseUrl: BASE,
      tokens,
      fetch: server.fetch as typeof fetch,
    });
    await client.fetch(`${BASE}/me`);
    expect(server.calls.map((c) => c.path)).toEqual(["/auth/refresh", "/me"]);
  });

  it("si el refresh responde 401 (vencido o reutilizado) limpia la sesión y avisa", async () => {
    const storage = memoryStorage();
    const tokens = new TokenStore(storage);
    tokens.set(pair("a", "k"));
    const onAuthLost = vi.fn();
    const fetch = vi.fn(async (input: Request | string) => {
      const url = typeof input === "string" ? input : input.url;
      return json(401, { error: { code: "unauthorized", message: url } });
    });
    const client = createAuthClient({
      baseUrl: BASE,
      tokens,
      fetch: fetch as typeof globalThis.fetch,
      onAuthLost,
    });
    const res = await client.fetch(`${BASE}/me`);
    expect(res.status).toBe(401);
    expect(onAuthLost).toHaveBeenCalledWith("expired");
    expect(tokens.hasSession()).toBe(false);
    expect(storage.length).toBe(0);
  });

  it("un error de red en el refresh no borra la sesión", async () => {
    const tokens = new TokenStore(memoryStorage());
    tokens.set(pair("a", "k", 1000));
    const client = createAuthClient({
      baseUrl: BASE,
      tokens,
      fetch: (async () => json(503, {})) as typeof fetch,
    });
    await expect(client.refresh()).rejects.toThrow();
    expect(tokens.hasSession()).toBe(true);
  });

  it("modo cookie: sin tokens manda credenciales y un 401 avisa", async () => {
    const tokens = new TokenStore(memoryStorage());
    const onAuthLost = vi.fn();
    const seen: Request[] = [];
    const fetch = vi.fn(async (req: Request) => {
      seen.push(req);
      return json(401, { error: { code: "unauthorized", message: "x" } });
    });
    const client = createAuthClient({
      baseUrl: BASE,
      tokens,
      credentials: "include",
      fetch: fetch as unknown as typeof globalThis.fetch,
      onAuthLost,
    });
    await client.fetch(`${BASE}/me`);
    expect(seen[0]?.headers.get("authorization")).toBeNull();
    expect(seen[0]?.credentials).toBe("include");
    expect(onAuthLost).toHaveBeenCalledOnce();
  });

  it("recupera el refresh de sessionStorage al recargar, pero nunca el access", () => {
    const storage = memoryStorage();
    new TokenStore(storage).set(pair("a", "k"));
    const reloaded = new TokenStore(storage);
    expect(reloaded.refresh).toBe(tok("k"));
    expect(reloaded.access).toBeNull();
    expect(storage.getItem("encorto.session")).not.toContain(tok("a"));
  });
});

describe("contra el simulador del contrato", () => {
  it("rota en cada uso y revoca la familia si un refresh se reutiliza", async () => {
    const backend = createMockBackend({ payEveryMs: 0 });
    const tokens = new TokenStore(memoryStorage());
    const onAuthLost = vi.fn();
    const auth = createAuthClient({
      baseUrl: BASE,
      tokens,
      fetch: backend.fetch as typeof fetch,
      onAuthLost,
    });
    const api = createApi(BASE, auth.fetch);

    await unwrap(api.POST("/auth/otp", { body: { phone: DEMO_PHONE } }));
    const first = await unwrap(
      api.POST("/auth/otp/verify", {
        body: { phone: DEMO_PHONE, code: DEMO_CODE },
      }),
    );
    tokens.set(first);
    expect(first.scope).toBe("operator");

    expect(await auth.refresh()).toBe(true);
    expect(tokens.refresh).not.toBe(first.refreshToken);
    const me = await unwrap(api.GET("/me"));
    expect(me.profile?.clabeMasked).toMatch(/^•••• \d{4}$/);

    // Un atacante reutiliza el refresh viejo: el backend revoca toda la familia.
    const stolen = await backend.fetch(`${BASE}/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: first.refreshToken }),
    });
    expect(stolen.status).toBe(401);

    expect(await auth.refresh()).toBe(false);
    expect(onAuthLost).toHaveBeenCalled();
    expect(tokens.hasSession()).toBe(false);
    backend.stop();
  });

  it("un teléfono sin cuenta abre sesión signup, limitada a /signup", async () => {
    const backend = createMockBackend({ payEveryMs: 0 });
    const tokens = new TokenStore(memoryStorage());
    const auth = createAuthClient({
      baseUrl: BASE,
      tokens,
      fetch: backend.fetch as typeof fetch,
    });
    const api = createApi(BASE, auth.fetch);
    await unwrap(api.POST("/auth/otp", { body: { phone: "5599998888" } }));
    const signup = await unwrap(
      api.POST("/auth/otp/verify", {
        body: { phone: "5599998888", code: DEMO_CODE },
      }),
    );
    tokens.set(signup);
    expect(signup.scope).toBe("signup");
    const { response } = await api.GET("/charges");
    expect(response.status).toBe(403);
    await expect(
      unwrap(
        api.PUT("/signup/draft", {
          body: {
            name: "Laura",
            clinic: "Consultorio",
            priceMinor: 55000,
            depositMinor: 0,
            clabe: "032180000118359718",
            holder: "Laura",
          },
        }),
      ),
    ).rejects.toMatchObject({ status: 422 });
    await unwrap(
      api.PUT("/signup/draft", {
        body: {
          name: "Laura",
          clinic: "Consultorio",
          priceMinor: 55000,
          depositMinor: 0,
          clabe: "032180000118359719",
          holder: "Laura",
        },
      }),
    );
    await unwrap(api.POST("/signup/confirm"));
    expect(await auth.refresh()).toBe(true);
    expect(tokens.scope).toBe("operator");
    backend.stop();
  });
});
