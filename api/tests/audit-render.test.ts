import { afterEach, describe, expect, it, vi } from "vitest";
import { htmlToPdf } from "@/lib/pdf";
import { renderTemplate } from "@/lib/render";

const vars = (...keys: string[]) => keys.map((key) => ({ key, label: key.toUpperCase(), required: false }));
const rows = (n: number) => Array.from({ length: n }, () => ({ c: "x" }));

describe("renderTemplate: topes", () => {
  it("listas anidadas: 422 plantilla_demasiado_grande en vez de congelar la API", () => {
    const html = "{{#each l}}{{#each ../l}}{{#each ../../l}}x{{/each}}{{/each}}{{/each}}";
    expect(() => renderTemplate({ html, variables: vars("l") }, { l: rows(500) })).toThrowError(
      expect.objectContaining({ status: 422, reason: "plantilla_demasiado_grande" }),
    );
  });

  it("un bloque grande repetido: 422 por caracteres", () => {
    const html = `{{#each l}}${"a".repeat(1_000_000)}{{/each}}`;
    expect(() => renderTemplate({ html, variables: vars("l") }, { l: rows(30) })).toThrowError(
      expect.objectContaining({ status: 422, reason: "plantilla_demasiado_grande" }),
    );
  });

  it("el contador se reinicia en cada render", () => {
    const tpl = { html: "{{#each l}}{{c}}{{/each}}", variables: vars("l") };
    for (let i = 0; i < 300; i++) expect(renderTemplate(tpl, { l: rows(500) })).toBe("x".repeat(500));
  });

  it("{{log x}}: 422 y no escribe en consola", () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const tpl = { html: "{{log rut}}", variables: vars("rut") };
    expect(() => renderTemplate(tpl, { rut: "12.345.678-9" })).toThrowError(expect.objectContaining({ status: 422 }));
    spies.forEach((s) => expect(s).not.toHaveBeenCalled());
    vi.restoreAllMocks();
  });
});

const g = globalThis as unknown as { browser?: Promise<unknown> };
// Navegador falso cuyo page.pdf() no termina nunca (salvo que se cierre el contexto).
function hangingBrowser() {
  const contexts: { closed: boolean }[] = [];
  const newContext = async () => {
    const ctx = { closed: false };
    contexts.push(ctx);
    return {
      newPage: async () => ({ setDefaultTimeout() {}, route: async () => {}, setContent: async () => {}, pdf: () => new Promise<Buffer>(() => {}) }),
      close: async () => void (ctx.closed = true),
    };
  };
  return { contexts, browser: { newContext } };
}

describe("htmlToPdf (navegador falso)", () => {
  afterEach(() => void (g.browser = undefined));

  it("page.pdf() colgado: 504 por plazo total y se cierra el contexto", async () => {
    const { contexts, browser } = hangingBrowser();
    g.browser = Promise.resolve(browser);
    await expect(htmlToPdf("x", { timeoutMs: 50 })).rejects.toMatchObject({ status: 504, reason: "pdf_timeout" });
    expect(contexts.map((c) => c.closed)).toEqual([true]);
  });

  it("cola llena: 429 (3 en curso + 20 en cola)", async () => {
    const { browser } = hangingBrowser();
    g.browser = Promise.resolve(browser);
    const jobs = Array.from({ length: 23 }, () => htmlToPdf("x", { timeoutMs: 300 }).catch((e) => e));
    await new Promise((r) => setTimeout(r, 20));
    await expect(htmlToPdf("x")).rejects.toMatchObject({ status: 429, reason: "cola_llena" });
    await Promise.all(jobs); // vencen por plazo y liberan el semáforo
  });
});

describe("CORS_ORIGINS", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("limpia espacios, barras finales y vacíos", async () => {
    vi.stubEnv("CORS_ORIGINS", "http://localhost:5173, http://localhost:4173/, ");
    vi.resetModules();
    const { env } = await import("@/lib/env");
    expect(env.corsOrigins).toEqual(["http://localhost:5173", "http://localhost:4173"]);
  });
});
