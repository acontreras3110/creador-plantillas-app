import { LiteParse } from "@llamaindex/liteparse";
import { afterAll, describe, expect, it } from "vitest";
import { htmlToPdf } from "@/lib/pdf";

// PDF de Chromium real, leído con LiteParse: posiciones en puntos, desde arriba de la hoja.
const g = globalThis as unknown as { browser?: Promise<{ close(): Promise<void> }> };
const parser = new LiteParse({ ocrEnabled: false, quiet: true, poolSize: 1, keepHeadersFooters: true });

afterAll(async () => {
  parser.close();
  await (await g.browser)?.close();
  g.browser = undefined;
});

async function items(html: string) {
  const { pages } = await parser.parse(await htmlToPdf(html));
  return pages.flatMap((p) => p.textItems);
}

/** El encabezado mide `height` px y termina en "FINCABECERA"; el cuerpo empieza en "CUERPO". */
const header = (height: number) =>
  `<header data-pdf-header><div style="height: ${height}px; display: flex; align-items: flex-end">FINCABECERA</div></header>`;

async function expectBelowHeader(html: string) {
  const found = await items(html);
  const end = found.find((i) => i.text.includes("FINCABECERA"));
  const body = found.find((i) => i.text.includes("CUERPO"));
  expect(end).toBeDefined();
  expect(body).toBeDefined();
  expect(body!.y).toBeGreaterThanOrEqual(end!.y + end!.height);
  return found;
}

const SMALL = "<style data-pdf-margins data-top='0.5' data-bottom='0.5'>@page { margin: 0.5cm !important; }</style>";

describe("el encabezado no tapa el contenido (PDF real)", () => {
  it("margen !important pequeño y encabezado alto", async () => {
    await expectBelowHeader(`<!DOCTYPE html><html><head>${SMALL}</head><body>${header(200)}<p>CUERPO</p></body></html>`);
  });

  it("HTML sin <head>, con y sin doctype", async () => {
    await expectBelowHeader(`${SMALL}${header(200)}<p>CUERPO</p>`);
    await expectBelowHeader(`${SMALL}<body>${header(200)}<p>CUERPO</p></body>`);
    await expectBelowHeader(`${SMALL}<!DOCTYPE html>${header(200)}<p>CUERPO</p>`);
  });

  it("<head> y </body> dentro de comentarios no imprimen CSS", async () => {
    const found = await expectBelowHeader(
      `<!-- <head> --><!DOCTYPE html><html><head><style>/* <head> <body> </body> */</style>${SMALL}</head>` +
        `<body>${header(200)}<p>CUERPO</p></body></html>`,
    );
    const text = found.map((i) => i.text).join(" ");
    expect(text).not.toMatch(/@page|margin|min-height|\*\//);
  });

  it("encabezado de unos 500 px", async () => {
    await expectBelowHeader(`<!DOCTYPE html><head>${SMALL}</head>${header(500)}<p>CUERPO</p>`);
  });

  it("encabezado enorme: 422", async () => {
    await expect(htmlToPdf(`${header(900)}<p>CUERPO</p>`)).rejects.toMatchObject({
      status: 422,
      reason: "encabezado_muy_alto",
    });
  });
});
