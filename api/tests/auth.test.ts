import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as documentPdf from "@/app/api/documents/pdf/route";
import * as documentRender from "@/app/api/documents/render/route";
import * as health from "@/app/api/health/route";
import * as list from "@/app/api/templates/route";
import * as byId from "@/app/api/templates/[id]/route";
import * as pdf from "@/app/api/templates/[id]/pdf/route";
import * as render from "@/app/api/templates/[id]/render/route";
import { buildOpenApi } from "@/lib/openapi";

// Verificador SIMULADO: la criptografía es de aws-jwt-verify; aquí se prueba qué hace la API.
const verify = vi.hoisted(() =>
  vi.fn(async (token: string) => {
    if (token === "token-ana") return { sub: "ana" };
    if (token === "token-bea") return { sub: "bea" };
    throw new Error("token inválido");
  }),
);
const create = vi.hoisted(() => vi.fn(() => ({ verify })));
vi.mock("aws-jwt-verify", () => ({ CognitoJwtVerifier: { create } }));

beforeEach(() => {
  vi.stubEnv("AUTH_DISABLED", "");
  vi.stubEnv("COGNITO_USER_POOL_ID", "us-east-1_prueba");
  vi.stubEnv("COGNITO_CLIENT_ID", "cliente-prueba");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const req = (method: string, token?: string, body?: unknown) =>
  new Request("http://test", {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
const input = { name: "De Ana", html: "<p>{{a}}</p>", variables: [{ key: "a", label: "A", required: true }] };
const data = { data: { a: "x" } };

/** Todas las rutas protegidas, con el token que se le dé. */
const protectedCalls = (token?: string, id = 1) => [
  () => list.GET(req("GET", token)),
  () => list.POST(req("POST", token, input)),
  () => byId.GET(req("GET", token), ctx(id)),
  () => byId.PUT(req("PUT", token, input), ctx(id)),
  () => byId.DELETE(req("DELETE", token), ctx(id)),
  () => render.POST(req("POST", token, data), ctx(id)),
  () => pdf.POST(req("POST", token, data), ctx(id)),
  () => documentRender.POST(req("POST", token, { ...input, ...data })),
  () => documentPdf.POST(req("POST", token, { ...input, ...data })),
];

describe("sin token o con uno inválido", () => {
  it("401 en todas las rutas protegidas, sin registrar el token", async () => {
    const lines: string[] = [];
    vi.stubEnv("LOG_LEVEL", "debug");
    const spies = (["log", "error"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...args) => void lines.push(args.join(" "))),
    );
    for (const token of [undefined, "token-SECRETO"]) {
      for (const call of protectedCalls(token)) {
        const res = await call();
        expect(res.status).toBe(401);
        expect(res.headers.get("www-authenticate")).toBe("Bearer");
      }
    }
    spies.forEach((s) => s.mockRestore());
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain("SECRETO");
  });

  it("pide un access token del user pool y cliente configurados", async () => {
    vi.stubEnv("COGNITO_CLIENT_ID", "otro-cliente"); // configuración nueva: verificador nuevo
    await list.GET(req("GET", "token-ana"));
    expect(create).toHaveBeenCalledWith({ userPoolId: "us-east-1_prueba", clientId: "otro-cliente", tokenUse: "access" });
  });
});

describe("sin configuración: falla cerrado", () => {
  it("503 en todas las rutas protegidas, también con token; health sigue público", async () => {
    vi.stubEnv("COGNITO_CLIENT_ID", "");
    for (const call of protectedCalls("token-ana")) expect((await call()).status).toBe(503);
    expect((await health.GET()).status).not.toBe(401);
  });

  it("AUTH_DISABLED con otro valor que no sea 1 no abre nada", async () => {
    vi.stubEnv("COGNITO_USER_POOL_ID", "");
    vi.stubEnv("AUTH_DISABLED", "true");
    expect((await list.GET(req("GET"))).status).toBe(503);
  });
});

describe("aislamiento entre dos usuarios", () => {
  it("cada uno ve y toca solo lo suyo; lo ajeno es 404 y `owner` no sale", async () => {
    const created = await list.POST(req("POST", "token-ana", input));
    expect(created.status).toBe(201);
    const t = await created.json();
    expect(t).not.toHaveProperty("owner");

    expect((await (await list.GET(req("GET", "token-bea"))).json()).items).toEqual([]);
    // Las rutas de una plantilla concreta, pedidas por Bea.
    for (const call of protectedCalls("token-bea", t.id).slice(2, 7)) expect((await call()).status).toBe(404);

    const mine = await (await list.GET(req("GET", "token-ana"))).json();
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).not.toHaveProperty("owner");

    const one = await (await byId.GET(req("GET", "token-ana"), ctx(t.id))).json();
    expect(one.name).toBe("De Ana"); // el PUT de Bea no la tocó
    expect(one).not.toHaveProperty("owner");
    const preview = await render.POST(req("POST", "token-ana", data), ctx(t.id));
    expect(await preview.json()).toEqual({ html: "<p>x</p>" });

    const put = await byId.PUT(req("PUT", "token-ana", { ...input, name: "v2" }), ctx(t.id));
    expect(await put.json()).not.toHaveProperty("owner");
    expect((await byId.DELETE(req("DELETE", "token-ana"), ctx(t.id))).status).toBe(204);
  });
});

describe("OpenAPI", () => {
  it("marca con bearer y 401 solo las rutas protegidas", () => {
    const doc = buildOpenApi();
    expect(doc.components.securitySchemes.bearerAuth.scheme).toBe("bearer");
    for (const [path, item] of Object.entries(doc.paths)) {
      for (const [method, op] of Object.entries(item as Record<string, { security?: unknown; responses?: object }>)) {
        if (method === "parameters") continue;
        const isProtected = path !== "/api/health";
        expect(Boolean(op.security)).toBe(isProtected);
        expect("401" in op.responses!).toBe(isProtected);
      }
    }
  });
});
