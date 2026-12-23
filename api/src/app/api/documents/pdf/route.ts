import { requireOwner } from "@/lib/auth";
import { DocumentPdfInput, prepareDocument } from "@/lib/documents";
import { body, handler } from "@/lib/http";
import { pdfResponse } from "@/lib/pdfResponse";

export const dynamic = "force-dynamic";
export const runtime = "nodejs"; // Playwright necesita Node (no Edge)

/** POST /api/documents/pdf  { name, html, variables, data, formats? } -> PDF del borrador. No guarda nada. */
export const POST = handler(async (req: Request) => {
  await requireOwner(req); // no hay nada que filtrar: basta con estar identificado
  const input = await body(req, DocumentPdfInput);
  return pdfResponse(prepareDocument(input), { data: input.data, formats: input.formats, signal: req.signal });
});
