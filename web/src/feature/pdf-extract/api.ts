// Llamada HTTP de «PDF a texto». Función PURA async: no sabe nada de React ni de caché.
// Tipos generados desde la API (npm run gen:api): ❌ copiar a mano la forma de la respuesta.
import { apiFetch } from '../../api/client'
import type { components } from '../../api/schema'

export type PdfExtractInput = components['schemas']['PdfExtractInput']
export type PdfExtractOut = components['schemas']['PdfExtractOut']

// 🔑 `signal` llega hasta fetch (apiFetch hace `...init`): al abortar se corta la conexión y la API
// deja de esperar el parseo. ❌ Ignorar la respuesta con un `if (cancelado) return`.
export const extractPdfContent = (pdfBase64: string, signal?: AbortSignal) => {
  const body: PdfExtractInput = { pdfBase64 }
  return apiFetch<PdfExtractOut>('/api/documents/extract', { method: 'POST', body: JSON.stringify(body), signal })
}
