import { describe, expect, it } from "vitest";
import { db } from "@/db";
import { templates } from "@/db/schema";
import * as list from "@/app/api/templates/route";
import { assertTemplateQuota, MAX_TEMPLATES_PER_USER } from "@/lib/limits";
import { countPdfPages } from "@/lib/pdfPages";
import { assertOutputPdfSize, MAX_OUTPUT_PDF_BYTES, MAX_OUTPUT_PDF_PAGES } from "@/lib/pdfResponse";

// Forma del PDF de Chromium (verificada con Playwright 1.65): `/Type /Page` por hoja y un `/Type /Pages`.
const pdfWith = (pages: number) =>
  Buffer.from(
    `%PDF-1.4\n<</Type /Catalog /Pages 2 0 R>>\n<</Type /Pages /Count ${pages}>>\n` +
      Array.from({ length: pages }, () => "<</Type /Page /Parent 2 0 R>>\n").join("") +
      "<</Type /Font>>\n",
    "latin1",
  );

describe("countPdfPages", () => {
  it("cuenta /Type /Page y no /Pages ni /Font", () => {
    expect(countPdfPages(pdfWith(1))).toBe(1);
    expect(countPdfPages(pdfWith(7))).toBe(7);
  });
  it("acepta la forma compacta /Type/Page", () => {
    expect(countPdfPages(Buffer.from("<</Type/Pages/Count 2>><</Type/Page>><</Type/Page/Parent 1 0 R>>"))).toBe(2);
  });
  it("sin páginas -> 0", () => {
    expect(countPdfPages(Buffer.from("no es un pdf"))).toBe(0);
  });
});

describe("tope del PDF generado", () => {
  it("acepta el límite exacto", () => {
    expect(() => assertOutputPdfSize(pdfWith(MAX_OUTPUT_PDF_PAGES))).not.toThrow();
    expect(() => assertOutputPdfSize(Buffer.alloc(MAX_OUTPUT_PDF_BYTES))).not.toThrow();
  });
  it("413 pdf_paginas con una página de más", () => {
    expect(() => assertOutputPdfSize(pdfWith(MAX_OUTPUT_PDF_PAGES + 1))).toThrowError(
      expect.objectContaining({ status: 413, reason: "pdf_paginas", message: expect.stringContaining("200") }),
    );
  });
  it("413 pdf_grande con un byte de más", () => {
    expect(() => assertOutputPdfSize(Buffer.alloc(MAX_OUTPUT_PDF_BYTES + 1))).toThrowError(
      expect.objectContaining({ status: 413, reason: "pdf_grande", message: expect.stringContaining("15 MB") }),
    );
  });
});

describe("máximo de plantillas por usuario", () => {
  const row = (owner: string | null, i: number) => ({ name: `t${i}`, html: "<p></p>", owner });

  it("409 al llegar al máximo; otro usuario y owner null no se ven afectados", async () => {
    await db.insert(templates).values(Array.from({ length: MAX_TEMPLATES_PER_USER - 1 }, (_, i) => row("ana", i)));
    await expect(assertTemplateQuota("ana", db)).resolves.toBeUndefined();
    await db.insert(templates).values(row("ana", 999));
    await expect(assertTemplateQuota("ana", db)).rejects.toMatchObject({ status: 409, reason: "limite_plantillas" });
    await expect(assertTemplateQuota("bea", db)).resolves.toBeUndefined();
    await expect(assertTemplateQuota(null, db)).resolves.toBeUndefined();
  });

  it("con AUTH_DISABLED (owner null) el POST no aplica el tope", async () => {
    const res = await list.POST(
      new Request("http://test/api/templates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "x", html: "<p>hola</p>", variables: [] }),
      }),
    );
    expect(res.status).toBe(201);
  });
});
