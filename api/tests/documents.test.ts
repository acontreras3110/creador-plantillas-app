import { afterAll, describe, expect, it, vi } from "vitest";
import * as pdf from "@/app/api/documents/pdf/route";
import * as preview from "@/app/api/documents/render/route";
import * as list from "@/app/api/templates/route";
import { buildOpenApi } from "@/lib/openapi";

const g = globalThis as unknown as { browser?: Promise<{ close(): Promise<void> }> };
const post = (body: unknown) => new Request("http://test", { method: "POST", body: JSON.stringify(body) });
const vars = (...keys: string[]) => keys.map((key) => ({ key, label: key.toUpperCase(), required: true }));
const draft = (html: string, ...keys: string[]) => ({ name: "Borrador local", html, variables: vars(...keys), data: {} });

describe("POST /api/documents/render", () => {
  it("sanea el html recibido, escapa los datos, no guarda nada ni arranca Chromium", async () => {
    const res = await preview.POST(
      post({
        ...draft(`<p onclick="x()">{{a}}</p><script>alert(1)</script><a href="javascript:alert(1)">x</a><a href="{{u}}">y</a>`, "a", "u"),
        data: { a: "<b>", u: "javascript:alert(1)" },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ html: "<p>&lt;b&gt;</p><a>x</a><a>y</a>" });
    expect((await (await list.GET()).json()).items).toEqual([]);
    expect(g.browser).toBeUndefined();
  });

  it("422 igual que al crear: variables sin definir, Handlebars inválido y cuerpo inválido", async () => {
    expect((await preview.POST(post(draft("{{a}}{{b}}", "a")))).status).toBe(422);
    expect((await preview.POST(post(draft("{{#if a}}", "a")))).status).toBe(422);
    expect((await preview.POST(post({ ...draft("x"), name: "" }))).status).toBe(422);
    expect((await preview.POST(post({ ...draft("{{a}}", "a"), data: { a: 1 } }))).status).toBe(422);
    expect((await preview.POST(post({ data: {} }))).status).toBe(422);
  });

  it("quitar contenido peligroso de un borrador no avisa en el log (solo debug, sin «al guardar»)", async () => {
    const lines: string[] = [];
    const spies = (["log", "info", "warn", "error"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...args) => void lines.push(args.join(" "))),
    );
    await preview.POST(post(draft("<p>a</p><script>x</script>")));
    spies.forEach((s) => s.mockRestore());
    expect(lines.join("\n")).not.toContain("al guardar");
  });

  it("no registra el contenido del borrador", async () => {
    const lines: string[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...args) => void lines.push(args.join(" "))),
    );
    await preview.POST(post(draft("<p>SECRETO-HTML</p><script>SECRETO-JS</script>{{#mal SECRETO}}")));
    await preview.POST(post(draft("<p>SECRETO-HTML</p><script>SECRETO-JS</script>")));
    spies.forEach((s) => s.mockRestore());
    expect(lines.join("\n")).not.toContain("SECRETO");
  });
});

describe("POST /api/documents/pdf (Playwright real)", () => {
  afterAll(async () => void (await (await g.browser)?.close()));

  it("devuelve el PDF con el enlace clicable; 422 sin obligatorios", async () => {
    const input = draft(`<p><a href="https://ejemplo.com/{{a}}">ir</a></p>`, "a");
    const ok = await pdf.POST(post({ ...input, data: { a: "ruta" } }));
    expect(ok.status).toBe(200);
    const out = await ok.json();
    expect(out.filename).toBe("Borrador_local.pdf");
    expect(Buffer.from(out.pdfBase64, "base64").toString("latin1")).toContain("/URI (https://ejemplo.com/ruta)");
    expect((await pdf.POST(post(input))).status).toBe(422);
  }, 60_000);
});

describe("openapi", () => {
  it("publica los endpoints de borradores", () => {
    const doc = buildOpenApi();
    expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining(["/api/documents/render", "/api/documents/pdf"]));
    expect(doc.components.schemas).toHaveProperty("DocumentPdfInput");
  });
});
