import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import * as preview from "@/app/api/documents/render/route";
import { MAX_BODY_BYTES } from "@/lib/http";
import { semaphore } from "@/lib/semaphore";
import { proxy } from "@/proxy";

const call = (method: string, headers: Record<string, string>, path = "/api/documents/pdf") =>
  proxy(new NextRequest(`http://localhost:3000${path}`, { method, headers: { host: "localhost:3000", ...headers } }));
const JSON_TYPE = { "content-type": "application/json" };

describe("proxy: lo que escribe o hace trabajo", () => {
  it("403 con Origin ajeno (también null), aunque sea text/plain sin preflight", async () => {
    for (const origin of ["http://malo.example", "null", "http://localhost:9999"]) {
      for (const path of ["/api/documents/render", "/api/documents/pdf", "/api/templates"]) {
        expect(call("POST", { origin, "content-type": "text/plain" }, path).status).toBe(403);
        expect(call("POST", { origin, ...JSON_TYPE }, path).status).toBe(403);
      }
      expect(call("DELETE", { origin }, "/api/templates/1").status).toBe(403);
    }
  });

  it("415 si el cuerpo no es application/json", () => {
    expect(call("POST", {}).status).toBe(415);
    expect(call("PUT", { "content-type": "text/plain" }, "/api/templates/1").status).toBe(415);
    expect(call("POST", { "content-type": "application/jsonp" }).status).toBe(415);
    const res = call("POST", { origin: "http://localhost:5173", "content-type": "multipart/form-data" });
    expect(res.status).toBe(415);
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:5173"); // el web puede leerlo
  });

  it("pasan el web, el mismo origen (Swagger UI), curl/Postman sin Origin, las lecturas y el preflight", () => {
    const ok: Record<string, string>[] = [{ origin: "http://localhost:5173" }, { origin: "http://localhost:3000" }, {}];
    for (const headers of ok)
      expect(call("POST", { ...headers, "content-type": "application/json; charset=utf-8" }).status).toBe(200);
    expect(call("DELETE", {}, "/api/templates/1").status).toBe(200);
    expect(call("GET", { origin: "http://malo.example" }, "/api/templates").status).toBe(200);
    expect(call("OPTIONS", { origin: "http://localhost:5173" }).status).toBe(204);
  });
});

describe("límites de los borradores", () => {
  it("413 si el cuerpo pasa del tope, diga lo que diga content-length", async () => {
    const big = "x".repeat(MAX_BODY_BYTES + 1);
    const post = (headers?: Record<string, string>) =>
      preview.POST(new Request("http://test", { method: "POST", body: big, headers }));
    expect((await post()).status).toBe(413);
    expect((await post({ "content-length": "10" })).status).toBe(413);
  });

  it("semáforo: máximo simultáneo, cola con tope y cancelación sin perder cupos", async () => {
    const withSlot = semaphore(2, { maxQueue: 2, onFull: () => new Error("llena") });
    const release: (() => void)[] = [];
    const task = (signal?: AbortSignal) => withSlot(() => new Promise<void>((r) => release.push(r)), signal);
    const cancel = new AbortController();
    const running = [task(), task()];
    const cancelled = task(cancel.signal);
    const queued = task();
    await expect(task()).rejects.toThrow("llena");
    cancel.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    expect(release).toHaveLength(2);
    release[0]!();
    await vi.waitFor(() => expect(release).toHaveLength(3));
    release.slice(1).forEach((r) => r());
    await Promise.all([...running, queued]);
  });
});
