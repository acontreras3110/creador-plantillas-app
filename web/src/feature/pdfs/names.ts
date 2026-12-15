// Nombre del objeto en S3:   <fecha de generación>_<nombre de la plantilla>.pdf
//                            2026-12-14T23-59-59-123Z_Póliza vida%2F2026.pdf
//
// ❌ <nombre>.pdf: el segundo PDF de la misma plantilla pisaría al primero.
// ❌ La fecha del CLIC: reintentar o pulsar dos veces crearía dos copias del mismo PDF.
// ✅ La fecha en que se GENERÓ: un PDF = una sola key; volver a subirlo escribe encima de sí mismo.
//
// S3 admite tildes y espacios tal cual. `/` crearía una subcarpeta: se escribe %2F (y `%` como %25
// para que la vuelta sea exacta). ❌ Cambiarlo por `-`: en «Mis PDF» saldría otro nombre.

const FILE = /^(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)_(.*)\.pdf$/

export function pdfFileName(templateName: string, generatedAt: number): string {
  const stamp = new Date(generatedAt).toISOString().replace(/[:.]/g, '-')
  // Fuera caracteres de control y medios emojis (el recorte a 150 puede partir uno).
  const name = templateName
    .replace(/[\p{Cc}\p{Cs}]/gu, '')
    .trim()
    .replace(/[%/\\]/g, encodeURIComponent)
  return `${stamp}_${name || 'documento'}.pdf`
}

/** Nombre de la plantilla a partir de la key. Un objeto subido por otra vía se muestra tal cual. */
export function displayName(fileName: string): string {
  const match = FILE.exec(fileName)
  return match ? match[2].replace(/%(25|2F|5C)/g, decodeURIComponent) : fileName.replace(/\.pdf$/i, '')
}

/**
 * Cabecera para «Descargar». ❌ `filename="Póliza.pdf"`: S3 rechaza lo que no sea ISO-8859-1.
 * ✅ Una versión ASCII de respaldo y `filename*` (RFC 5987) con el nombre real en UTF-8.
 */
export function attachmentHeader(name: string): string {
  const fileName = `${name.replace(/[/\\]/g, '-')}.pdf`
  const ascii = fileName.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^ -~]|["%]/g, '_')
  const utf8 = encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`
}
