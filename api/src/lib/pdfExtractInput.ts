import { HttpError } from "./http";

/**
 * Tope del PDF ya decodificado. En Lambda la petición admite ~6 MB (Function URL) y el Base64 pesa 4/3:
 * 4 MB de PDF -> ~5,3 MB de Base64 (+ JSON). Un tope mayor no se podría alcanzar allí.
 */
export const MAX_PDF_BYTES = 4 * 1024 * 1024;
export const MAX_PDF_MB = MAX_PDF_BYTES / 1024 / 1024;

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Base64 -> Buffer de un PDF. Entrada NO confiable: 400 si no es Base64 ni PDF, 413 si pesa demasiado. */
export function decodePdf(pdfBase64: string): Buffer {
  const value = pdfBase64.trim();
  if (value.length % 4 !== 0 || !BASE64.test(value)) {
    throw new HttpError(400, "pdfBase64 no es Base64 válido (envía solo el Base64, sin prefijo data:)", "base64_invalido");
  }
  const pdf = Buffer.from(value, "base64");
  if (pdf.length > MAX_PDF_BYTES) {
    throw new HttpError(413, `El PDF es demasiado grande (máx. ${MAX_PDF_MB} MB)`, "pdf_grande");
  }
  // Los lectores toleran basura antes de la cabecera (hasta 1 KB), como el front.
  if (!pdf.subarray(0, 1024).includes("%PDF-")) {
    throw new HttpError(400, "El archivo no es un PDF (falta la cabecera %PDF-)", "no_es_pdf");
  }
  return pdf;
}
