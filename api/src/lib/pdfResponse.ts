import { extractPdf, type Extraction } from "./extract";
import { HttpError, json } from "./http";
import { htmlToPdf } from "./pdf";
import { renderTemplate, type RenderData } from "./render";
import type { PdfFormat } from "./schemas";
import type { Template } from "@/db/schema";

/** Tope del PDF GENERADO (el de entrada, `MAX_PDF_BYTES`, es otro, ver pdfExtractInput.ts). */
export const MAX_OUTPUT_PDF_BYTES = 15 * 1024 * 1024;
export const MAX_OUTPUT_PDF_PAGES = 200;

/**
 * Páginas de un PDF: objetos `/Type /Page` (no `/Pages`, que es el árbol). Sirve para el PDF
 * que genera Chromium (sin cifrar y sin streams de objetos comprimidos), no para PDF ajenos.
 */
export function countPdfPages(pdf: Buffer): number {
  return pdf.toString("latin1").match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
}

/** 413 si el PDF generado pesa o tiene demasiado. */
export function assertOutputPdfSize(pdf: Buffer) {
  if (pdf.length > MAX_OUTPUT_PDF_BYTES) {
    throw new HttpError(
      413,
      `El PDF generado es demasiado grande (máx. ${MAX_OUTPUT_PDF_BYTES / 1024 / 1024} MB). Reduce el contenido o las imágenes.`,
      "pdf_grande",
    );
  }
  if (countPdfPages(pdf) > MAX_OUTPUT_PDF_PAGES) {
    throw new HttpError(
      413,
      `El PDF generado tiene demasiadas páginas (máx. ${MAX_OUTPUT_PDF_PAGES}). Reduce el contenido.`,
      "pdf_paginas",
    );
  }
}

type Options = { data: RenderData; formats?: PdfFormat[]; signal: AbortSignal; templateId?: number };

/**
 * Plantilla + datos -> { filename, pdfBase64, extracted?, extractionError? }.
 * Camino ÚNICO para las plantillas guardadas y los borradores: mismo render y mismos límites.
 * Con `formats` se extrae además el contenido del PDF; si eso falla, el PDF se devuelve igual.
 * Si el cliente corta, se cancela la generación y se responde 499 (nadie lo lee: no es un error).
 */
export async function pdfResponse(
  template: Pick<Template, "name" | "variables"> & { html: string },
  { data, formats, signal, templateId }: Options,
) {
  const html = renderTemplate(template, data);
  let pdf: Buffer;
  let extraction: Extraction = {};
  try {
    pdf = await htmlToPdf(html, { signal, templateId });
    assertOutputPdfSize(pdf);
    if (formats?.length) extraction = await extractPdf(pdf, formats, { signal, templateId });
  } catch (e) {
    if (signal.aborted) return new Response(null, { status: 499 });
    throw e;
  }
  const filename = `${template.name.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 80) || "documento"}.pdf`;
  return json({ filename, pdfBase64: pdf.toString("base64"), ...extraction });
}
