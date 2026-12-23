/**
 * Páginas de un PDF: objetos `/Type /Page` (no `/Pages`, que es el árbol). Sirve para el PDF
 * que genera Chromium (sin cifrar y sin streams de objetos comprimidos), no para PDF ajenos.
 */
export function countPdfPages(pdf: Buffer): number {
  return pdf.toString("latin1").match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
}
