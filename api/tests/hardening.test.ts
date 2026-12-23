import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as list from "@/app/api/templates/route";
import * as byId from "@/app/api/templates/[id]/route";
import { db } from "@/db";
import { templates } from "@/db/schema";
import { getHtmlStore, s3Region, setHtmlStore } from "@/lib/htmlStore";
import type { MemoryHtmlStore } from "./helpers/memoryHtmlStore";
import { isValidImageDataUri, MAX_IMAGE_BYTES, neutralizeCssDataUrls } from "@/lib/imageData";
import { decodePdf, MAX_PDF_BYTES } from "@/lib/pdfExtractInput";
import { analyzeVariables, buildDataMapping, prepareTemplate, sanitizeTemplateHtml } from "@/lib/template";

const htmlStore = getHtmlStore() as MemoryHtmlStore;
const b64 = (bytes: number[] | Buffer | string) => Buffer.from(bytes as never).toString("base64");
const PNG = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const svgUri = (svg: string) => `data:image/svg+xml;base64,${b64(svg)}`;
const req = (method: string, body?: unknown) =>
  new Request("http://test/api/templates", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
const input = (html: string) => ({ name: "T", html, variables: [{ key: "a", label: "A", required: true }] });

/** Mide el tiempo de una función (ms). */
const time = (fn: () => void) => {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
};

beforeEach(() => {
  htmlStore.objects.clear();
  setHtmlStore(htmlStore);
  vi.restoreAllMocks();
});

describe("región de S3", () => {
  it("HTML_S3_REGION > AWS_REGION > us-east-1", () => {
    expect(s3Region({ HTML_S3_REGION: "eu-west-1", AWS_REGION: "us-east-2" })).toBe("eu-west-1");
    expect(s3Region({ AWS_REGION: "us-east-2" })).toBe("us-east-2");
    expect(s3Region({})).toBe("us-east-1");
  });
});

describe("contaminación de Object.prototype", () => {
  const html = "{{#each lista}}{{this.__proto__.get}}{{/each}}";
  const defs = [{ key: "lista", label: "L", required: false }];
  const intact = () => {
    expect(({} as Record<string, unknown>).get).toBeUndefined();
    expect(() => Object.defineProperty({}, "x", { get: () => 1 })).not.toThrow();
  };

  it("prepareTemplate rechaza __proto__ / constructor / prototype con 422 y no contamina", () => {
    for (const bad of [html, "{{__proto__.x}}", "{{constructor.name}}", "{{#each a}}{{prototype}}{{/each}}", "{{#each constructor}}{{x}}{{/each}}"]) {
      expect(() => prepareTemplate(bad, [...defs, { key: "a", label: "A", required: false }]), bad).toThrowError(
        expect.objectContaining({ status: 422, reason: "variable_no_permitida" }),
      );
    }
    intact();
  });

  it("buildDataMapping (filas viejas) las ignora sin contaminar", () => {
    expect(buildDataMapping(html)).toEqual({ lista: [] });
    expect(buildDataMapping("{{a.__proto__.get}} {{b.c}}")).toEqual({ b: { c: "" } });
    expect(Object.keys(analyzeVariables(html, { strict: false }))).toEqual([]);
    intact();
  });

  it("claves que existen en Object.prototype (toString, get...) son variables normales", () => {
    expect(buildDataMapping("{{a.toString}} {{a.valueOf}}")).toEqual({ a: { toString: "", valueOf: "" } });
    intact();
  });

  it("POST devuelve 422", async () => {
    const res = await list.POST(req("POST", { name: "T", html, variables: defs }));
    expect(res.status).toBe(422);
    intact();
  });
});

describe("guardar no borra contenido legítimo", () => {
  it("<img src=\"data:image/png;base64,{{firma}}\"> se conserva y firma se detecta", () => {
    const html = '<img src="data:image/png;base64,{{firma}}" alt="x">';
    expect(sanitizeTemplateHtml(html)).toBe(html);
    const p = prepareTemplate(html, [{ key: "firma", label: "Firma", required: false }]);
    expect(p.html).toBe(html);
    expect(p.variables.map((v) => v.key)).toEqual(["firma"]);
  });

  it("tras renderizar sigue revalidándose (valor inválido -> se quita)", async () => {
    const { renderTemplate } = await import("@/lib/render");
    const t = { variables: [{ key: "firma", label: "F", required: false }], html: '<img src="data:image/png;base64,{{firma}}">' };
    expect(renderTemplate(t, { firma: PNG })).toContain(`base64,${PNG}`);
    expect(renderTemplate(t, { firma: b64("<?php ?>") })).toBe("<img>");
  });

  it("@font-face con data: de fuente se conserva; lo inválido sigue neutralizado", () => {
    const font = `@font-face{font-family:F;src:url(data:font/woff2;base64,d09GMgABAAAA) format("woff2"),url("data:application/x-font-ttf;base64,AAEAAAAL"),url(data:application/vnd.ms-fontobject;base64,AAAA)}`;
    expect(neutralizeCssDataUrls(font)).toEqual({ css: font, removed: 0, oversized: 0 });
    expect(sanitizeTemplateHtml(`<style>${font}</style>`)).toBe(`<style>${font}</style>`);
    const mixed = neutralizeCssDataUrls(`a{b:url(data:text/html;base64,PHNjcmlwdD4=)} c{d:url(data:application/x-php;base64,AAAA)}`);
    expect(mixed.css).toBe("a{b:url()} c{d:url()}");
    expect(mixed.removed).toBe(2);
  });

  it("imagen > 1,5 MB: 413 imagen_grande (no se recorta en silencio), también en style y <style>", () => {
    const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(MAX_IMAGE_BYTES)]).toString("base64");
    const uri = `data:image/png;base64,${big}`;
    for (const html of [`<img src="${uri}">`, `<div style="background:url(${uri})"></div>`, `<style>a{background:url(${uri})}</style>`]) {
      expect(() => prepareTemplate(html, []), html.slice(0, 20)).toThrowError(expect.objectContaining({ status: 413, reason: "imagen_grande" }));
    }
    // Un data: inválido de tamaño normal sigue quitándose sin error.
    expect(prepareTemplate(`<img src="data:image/png;base64,${b64("<?php ?>")}">`, []).html).toBe("<img>");
  });

  it("SVG: admite <image> con raster data: válido; rechaza raster falso, SVG anidado y URLs externas", () => {
    const ok = `<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,${PNG}" width="1" height="1"/></svg>`;
    expect(isValidImageDataUri(svgUri(ok))).toBe(true);
    expect(sanitizeTemplateHtml(`<img src="${svgUri(ok)}">`)).toBe(`<img src="${svgUri(ok)}">`);
    const fake = `<svg><image href="data:image/png;base64,${b64("<?php ?>")}"/></svg>`;
    expect(isValidImageDataUri(svgUri(fake))).toBe(false);
    expect(isValidImageDataUri(svgUri(`<svg><image href="data:image/svg+xml;base64,${b64(ok)}"/></svg>`))).toBe(false);
    expect(isValidImageDataUri(svgUri(`<svg><image href="https://evil.test/x.png"/></svg>`))).toBe(false);
    expect(isValidImageDataUri(svgUri(`<svg><image href="data:text/html;base64,PHNjcmlwdD4="/></svg>`))).toBe(false);
    expect(isValidImageDataUri(svgUri(`<svg onload="x()"><image href="data:image/png;base64,${PNG}"/></svg>`))).toBe(false);
  });

  it("SVG: style con url(&quot;#g&quot;) y entidades nombradas", () => {
    expect(isValidImageDataUri(svgUri('<svg><defs><linearGradient id="g"/></defs><rect style="fill:url(&quot;#g&quot;)"/></svg>'))).toBe(true);
    expect(isValidImageDataUri(svgUri('<svg><rect style="fill:url(&quot;https://evil.test/x&quot;)"/></svg>'))).toBe(false);
    expect(isValidImageDataUri(svgUri('<svg><rect style="fill:url(&apos;http://evil.test&apos;)"/></svg>'))).toBe(false);
    expect(isValidImageDataUri(svgUri("<svg>&lt;script&gt;alert(1)&lt;/script&gt;</svg>"))).toBe(false);
    expect(isValidImageDataUri(svgUri('<svg><a href="&amp;#106;avascript:alert(1)"/></svg>'))).toBe(false);
    expect(isValidImageDataUri(svgUri('<?xml-stylesheet href="x.css"?><svg/>'))).toBe(false);
    expect(isValidImageDataUri(svgUri('<!DOCTYPE svg [<!ENTITY x "y">]><svg>&x;</svg>'))).toBe(false);
    expect(isValidImageDataUri(svgUri('<!DOCTYPE svg [ ]><svg/>'))).toBe(false);
  });
});

describe("ReDoS", () => {
  it.each([
    ["url( + espacios sin )", "<style>url(" + " ".repeat(200_000)],
    ["url( repetido sin )", "<style>" + "url(".repeat(50_000)],
    ["url( repetido con ) al final", "<style>" + "url(".repeat(50_000) + ")"],
    ["url(a espacios b)", "<style>a{b:url(a" + " ".repeat(200_000) + "b)}"],
    ["url(\" sin cierre", "<style>" + 'url("'.repeat(40_000)],
    ["@import + espacios", "<style>" + "@import" + " ".repeat(200_000)],
  ])("sanitizeTemplateHtml/neutralizeCssDataUrls: %s < 200 ms", (_n, html) => {
    expect(time(() => sanitizeTemplateHtml(html))).toBeLessThan(200);
    expect(time(() => neutralizeCssDataUrls(html))).toBeLessThan(200);
  });

  it.each([
    ["<!doctype repetido sin > ni [", "<svg>" + "<!doctype ".repeat(25_000)],
    ["<!doctype sin [", "<!doctype html" + " ".repeat(200_000)],
    ["<!doctype con [ lejos", "<!doctype x ".repeat(20_000) + ">" .repeat(1) + "["],
    ["href=\" repetido", "<svg>" + 'href="'.repeat(40_000)],
    ["url( en SVG", "<svg>" + "url(".repeat(50_000)],
  ])("SVG: %s < 200 ms", (_n, svg) => {
    expect(time(() => isValidImageDataUri(svgUri(svg)))).toBeLessThan(200);
  });
});

describe("BD confirmó pero la respuesta falló: no se borra el objeto", () => {
  it("POST: INSERT aplicado y error -> el objeto nuevo se conserva; sin INSERT -> se borra", async () => {
    const real = db.insert.bind(db);
    vi.spyOn(db, "insert").mockImplementation(((table: never) => {
      const b = real(table);
      return { values: (v: never) => ({ returning: async () => { await b.values(v).returning(); throw new Error("conexión cortada"); } }) };
    }) as never);
    const res = await list.POST(req("POST", input("<p>{{a}}</p>")));
    expect(res.status).toBe(500);
    const [row] = await db.select().from(templates).where(eq(templates.name, "T"));
    expect(row?.htmlKey).toBeTruthy();
    expect(htmlStore.objects.has(row!.htmlKey!)).toBe(true);

    htmlStore.objects.clear();
    vi.restoreAllMocks();
    vi.spyOn(db, "insert").mockImplementation((() => ({ values: () => ({ returning: async () => { throw new Error("rechazado"); } }) })) as never);
    expect((await list.POST(req("POST", input("<p>{{a}}</p>")))).status).toBe(500);
    expect(htmlStore.objects.size).toBe(0);
  });

  it("PUT: UPDATE aplicado y error -> se conserva el objeto nuevo; sin UPDATE -> se borra", async () => {
    const created = await (await list.POST(req("POST", input("<p>{{a}}</p>")))).json();
    const before = (await db.select().from(templates).where(eq(templates.id, created.id)))[0]!;
    const real = db.update.bind(db);
    vi.spyOn(db, "update").mockImplementation(((table: never) => ({
      set: (v: never) => ({ where: (w: never) => ({ returning: async () => { await real(table).set(v).where(w).returning(); throw new Error("conexión cortada"); } }) }),
    })) as never);
    expect((await byId.PUT(req("PUT", input("<p>nuevo {{a}}</p>")), ctx(created.id))).status).toBe(500);
    const after = (await db.select().from(templates).where(eq(templates.id, created.id)))[0]!;
    expect(after.htmlKey).not.toBe(before.htmlKey);
    expect(htmlStore.objects.get(after.htmlKey!)).toContain("nuevo");

    vi.restoreAllMocks();
    const keys = new Set(htmlStore.objects.keys());
    vi.spyOn(db, "update").mockImplementation((() => ({ set: () => ({ where: () => ({ returning: async () => { throw new Error("rechazado"); } }) }) })) as never);
    expect((await byId.PUT(req("PUT", input("<p>otro {{a}}</p>")), ctx(created.id))).status).toBe(500);
    expect(new Set(htmlStore.objects.keys())).toEqual(keys);
  });
});

describe("tope del PDF de entrada", () => {
  it("4 MB: 413 con un byte de más y mensaje con 4 MB", () => {
    expect(MAX_PDF_BYTES).toBe(4 * 1024 * 1024);
    const pdf = (n: number) => Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(n - 9)]).toString("base64");
    expect(decodePdf(pdf(MAX_PDF_BYTES)).length).toBe(MAX_PDF_BYTES);
    expect(() => decodePdf(pdf(MAX_PDF_BYTES + 1))).toThrowError(expect.objectContaining({ status: 413, message: expect.stringContaining("4 MB") }));
  });
});
