import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as list from "@/app/api/templates/route";
import * as byId from "@/app/api/templates/[id]/route";
import * as render from "@/app/api/templates/[id]/render/route";
import { db } from "@/db";
import { templates } from "@/db/schema";
import { getHtmlStore, S3HtmlStore, setHtmlStore } from "@/lib/htmlStore";
import { MemoryHtmlStore } from "./helpers/memoryHtmlStore";

// El almacén en memoria lo instala tests/setup.ts
const htmlStore = getHtmlStore() as MemoryHtmlStore;

const req = (method: string, body?: unknown) =>
  new Request("http://test/api/templates", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
const input = (html: string) => ({ name: "T", html, variables: [{ key: "a", label: "A", required: true }] });
const row = async (id: number) => (await db.select().from(templates).where(eq(templates.id, id)))[0]!;

beforeEach(() => {
  htmlStore.objects.clear();
  setHtmlStore(htmlStore);
  vi.restoreAllMocks();
});

describe("MemoryHtmlStore", () => {
  it("put / get / delete", async () => {
    const s = new MemoryHtmlStore();
    await s.put("k", "<p>x</p>");
    expect(await s.get("k")).toBe("<p>x</p>");
    await s.delete("k");
    await expect(s.get("k")).rejects.toThrow();
  });
});

describe("S3HtmlStore", () => {
  it("usa bucket y clave, y lee el cuerpo como texto", async () => {
    const send = vi.fn(async (cmd: { input: Record<string, unknown> }) =>
      cmd.constructor.name === "GetObjectCommand" ? { Body: { transformToString: async () => "<p>hola</p>" } } : {},
    );
    const s = new S3HtmlStore({ send } as never, "b");
    await s.put("templates/x.html", "<p>hola</p>");
    expect(await s.get("templates/x.html")).toBe("<p>hola</p>");
    await s.delete("templates/x.html");
    expect(send.mock.calls.map(([c]) => [c.constructor.name, c.input.Bucket, c.input.Key])).toEqual([
      ["PutObjectCommand", "b", "templates/x.html"],
      ["GetObjectCommand", "b", "templates/x.html"],
      ["DeleteObjectCommand", "b", "templates/x.html"],
    ]);
  });

  it("clave inexistente (NoSuchKey o 403 AccessDenied por falta de ListBucket): error controlado", async () => {
    for (const err of [
      Object.assign(new Error("x"), { name: "NoSuchKey" }),
      Object.assign(new Error("x"), { name: "AccessDenied", $metadata: { httpStatusCode: 403 } }),
    ]) {
      const s = new S3HtmlStore({ send: async () => Promise.reject(err) } as never, "b");
      await expect(s.get("templates/falta.html")).rejects.toMatchObject({ status: 500, reason: "html_no_encontrado" });
    }
    // Otros fallos (red, 500 de S3) se propagan tal cual
    const boom = new Error("red");
    await expect(new S3HtmlStore({ send: async () => Promise.reject(boom) } as never, "b").get("k")).rejects.toBe(boom);
  });

  it("sin HTML_BUCKET: 503 claro, sin respaldo en la BD", async () => {
    setHtmlStore(null);
    const prev = process.env.HTML_BUCKET;
    delete process.env.HTML_BUCKET;
    try {
      expect(() => getHtmlStore()).toThrow("Almacenamiento no configurado");
      const res = await list.POST(req("POST", input("<p>{{a}}</p>")));
      expect(res.status).toBe(503);
      expect((await res.json()).detail).toBe("Almacenamiento no configurado");
    } finally {
      if (prev !== undefined) process.env.HTML_BUCKET = prev;
    }
  });
});

describe("HTML de plantillas en el almacén", () => {
  it("POST → GET → PUT → DELETE: la BD guarda solo metadatos", async () => {
    const created = await (await list.POST(req("POST", input("<p>{{a}}</p>")))).json();
    expect(created.html).toBe("<p>{{a}}</p>");
    expect(created).not.toHaveProperty("htmlKey");
    const r1 = await row(created.id);
    expect(r1.html).toBeNull();
    expect(r1.htmlKey).toMatch(/^templates\/[0-9a-f-]{36}\.html$/);
    expect(r1.dataMapping).toEqual({ a: "" });
    expect(htmlStore.objects.get(r1.htmlKey!)).toBe("<p>{{a}}</p>");

    const got = await (await byId.GET(req("GET"), ctx(created.id))).json();
    expect(got.html).toBe("<p>{{a}}</p>");
    expect(got.dataMapping).toEqual({ a: "" });

    // El listado no toca el almacén ni devuelve html
    const getSpy = vi.spyOn(htmlStore, "get");
    const items = (await (await list.GET()).json()).items;
    expect(getSpy).not.toHaveBeenCalled();
    expect(items[0]).not.toHaveProperty("html");
    expect(items[0]).not.toHaveProperty("htmlKey");
    expect(items[0].dataMapping).toEqual({ a: "" });

    // La vista previa sí lee el almacén
    const prev = await render.POST(req("POST", { data: { a: "x" } }), ctx(created.id));
    expect(await prev.json()).toEqual({ html: "<p>x</p>" });

    // PUT: objeto nuevo, el viejo se borra
    const put = await byId.PUT(req("PUT", input("<b>{{a}}</b>")), ctx(created.id));
    expect(put.status).toBe(200);
    const r2 = await row(created.id);
    expect(r2.htmlKey).not.toBe(r1.htmlKey);
    expect(htmlStore.objects.has(r1.htmlKey!)).toBe(false);
    expect([...htmlStore.objects.values()]).toEqual(["<b>{{a}}</b>"]);

    // DELETE: fila y objeto
    expect((await byId.DELETE(req("DELETE"), ctx(created.id))).status).toBe(204);
    expect(htmlStore.objects.size).toBe(0);
  });

  it("fila legada (html en la BD) se lee y lista sin almacén; un PUT la pasa al almacén", async () => {
    const [legacy] = await db
      .insert(templates)
      .values({ name: "L", html: "<p>{{a}}</p>", variables: [{ key: "a", label: "A", required: true }] })
      .returning();
    const id = legacy!.id;
    setHtmlStore(null); // sin almacén configurado: leer una legada no lo necesita
    const prevBucket = process.env.HTML_BUCKET;
    delete process.env.HTML_BUCKET;
    try {
      const got = await (await byId.GET(req("GET"), ctx(id))).json();
      expect(got.html).toBe("<p>{{a}}</p>");
      expect(got.dataMapping).toEqual({ a: "" });
      const item = (await (await list.GET()).json()).items.find((i: { id: number }) => i.id === id);
      expect(item.dataMapping).toEqual({ a: "" });
    } finally {
      if (prevBucket !== undefined) process.env.HTML_BUCKET = prevBucket;
      setHtmlStore(htmlStore);
    }
    await byId.PUT(req("PUT", input("<i>{{a}}</i>")), ctx(id));
    const r = await row(id);
    expect(r.html).toBeNull();
    expect(htmlStore.objects.get(r.htmlKey!)).toBe("<i>{{a}}</i>");
  });

  it("si la BD falla tras subir el objeto, se limpia", async () => {
    vi.spyOn(db, "insert").mockImplementation(() => {
      throw new Error("BD caída");
    });
    const res = await list.POST(req("POST", input("<p>{{a}}</p>")));
    expect(res.status).toBe(500);
    expect(htmlStore.objects.size).toBe(0);
  });

  it("PUT sobre plantilla inexistente: 404 y nada en el almacén", async () => {
    expect((await byId.PUT(req("PUT", input("<p>{{a}}</p>")), ctx(987654))).status).toBe(404);
    expect(htmlStore.objects.size).toBe(0);
  });

  it("si borrar el objeto falla, la petición sigue bien", async () => {
    const created = await (await list.POST(req("POST", input("<p>{{a}}</p>")))).json();
    vi.spyOn(htmlStore, "delete").mockRejectedValue(new Error("S3 caído"));
    expect((await byId.DELETE(req("DELETE"), ctx(created.id))).status).toBe(204);
  });
});
