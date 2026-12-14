import { extractPdf, type Extraction } from "./extract";
import { json } from "./http";
import { htmlToPdf } from "./pdf";
import { renderTemplate, type RenderData } from "./render";
import type { PdfFormat } from "./schemas";
import type { Template } from "@/db/schema";

type Options = { data: RenderData; formats?: PdfFormat[]; signal: AbortSignal; templateId?: number };

/**
 * Plantilla + datos -> { filename, pdfBase64, extracted?, extractionError? }.
 * Camino ÚNICO para las plantillas guardadas y los borradores: mismo render y mismos límites.
 * Con `formats` se extrae además el contenido del PDF; si eso falla, el PDF se devuelve igual.
 * Si el cliente corta, se cancela la generación y se responde 499 (nadie lo lee: no es un error).
 */
export async function pdfResponse(
  template: Pick<Template, "name" | "html" | "variables">,
  { data, formats, signal, templateId }: Options,
) {
  const html = renderTemplate(template, data);
  let pdf: Buffer;
  let extraction: Extraction = {};
  try {
    pdf = await htmlToPdf(html, { signal, templateId });
    if (formats?.length) extraction = await extractPdf(pdf, formats, { signal, templateId });
  } catch (e) {
    if (signal.aborted) return new Response(null, { status: 499 });
    throw e;
  }
  const filename = `${template.name.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 80) || "documento"}.pdf`;
  return json({ filename, pdfBase64: pdf.toString("base64"), ...extraction });
}
