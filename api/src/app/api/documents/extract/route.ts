import { requireOwner } from "@/lib/auth";
import { extractPdf } from "@/lib/extract";
import { body, handler, json } from "@/lib/http";
import { decodePdf } from "@/lib/pdfExtractInput";
import { PdfExtractInput } from "@/lib/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs"; // LiteParse es nativo (no Edge)

/**
 * POST /api/documents/extract  { pdfBase64 } -> { extracted?, extractionError? }
 * Misma extracción que «Rellenar» (los tres formatos, un solo parseo). No guarda nada.
 * Un fallo de la extracción NO es un error de la petición: va en `extractionError`.
 */
export const POST = handler(async (req: Request) => {
  await requireOwner(req); // nada que filtrar: basta con estar identificado
  const { pdfBase64 } = await body(req, PdfExtractInput);
  const pdf = decodePdf(pdfBase64);
  try {
    return json(await extractPdf(pdf, ["markdown", "text", "json"], { signal: req.signal }));
  } catch (e) {
    if (req.signal.aborted) return new Response(null, { status: 499 }); // el cliente canceló: nadie lo lee
    throw e;
  }
});
