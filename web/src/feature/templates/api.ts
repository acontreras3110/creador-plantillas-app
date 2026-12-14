// Llamadas HTTP de plantillas. Funciones PURAS async: no saben nada de React ni de caché.
// (La caché/estado async la pone TanStack Query en queries.ts.)
//
// Tipos GENERADOS desde la API (npm run gen:api -> src/api/schema.d.ts):
// ❌ copiar a mano el tipo de la respuesta (se desincroniza cuando cambia la API)
// ✅ components['schemas'][...]: si la API cambia, regenerar y TS marca lo que se rompió.
import { apiFetch } from '../../api/client'
import type { components } from '../../api/schema'

export type Template = components['schemas']['TemplateOut']
export type TemplateSummary = components['schemas']['TemplateSummary']
export type TemplateInput = components['schemas']['TemplateInput']
type TemplateList = components['schemas']['TemplateList']

/** Listado SIN html (puede pesar cientos de KB): solo para elegir. */
export const listTemplates = () => apiFetch<TemplateList>('/api/templates').then((r) => r.items)

export const getTemplate = (id: number) => apiFetch<Template>(`/api/templates/${id}`)

export const createTemplate = (input: TemplateInput) =>
  apiFetch<Template>('/api/templates', { method: 'POST', body: JSON.stringify(input) })

/** PUT = reemplazo completo (html + variables viajan juntos y deben ser coherentes). */
export const updateTemplate = (id: number, input: TemplateInput) =>
  apiFetch<Template>(`/api/templates/${id}`, { method: 'PUT', body: JSON.stringify(input) })

export const deleteTemplate = (id: number) => apiFetch<void>(`/api/templates/${id}`, { method: 'DELETE' })

// ---------- Paso 6: PDF ----------
export type RenderInput = components['schemas']['RenderInput']
export type PdfInput = components['schemas']['PdfInput']
export type PdfOut = components['schemas']['PdfOut']
export type PdfFormat = NonNullable<PdfInput['formats']>[number]

// Se piden los tres de una vez: la API hace UN solo parseo para todos.
// ❌ Pedir cada formato al abrir su pestaña: habría que generar el PDF otra vez (y sería OTRO PDF).
const PDF_FORMATS: PdfFormat[] = ['markdown', 'text', 'json']

// 🔑 AbortSignal (paso 7): el "mando de cancelar" de una petición. Quien llama lo pasa y
// aquí solo se reenvía hasta fetch (apiFetch hace `...init`, así que llega tal cual).
// Al abortar, fetch corta la conexión y la promesa RECHAZA con un error "AbortError".
// ❌ Ignorar la respuesta con un `if (cancelado) return`: la petición sigue gastando servidor.
// ✅ signal: se corta de verdad (la API detecta el corte y deja de generar el PDF).

/** Ruta del endpoint: la comparten «Generar PDF» y la pestaña «Postman». */
export const pdfPath = (id: number) => `/api/templates/${id}/pdf`

/** El servidor rellena la plantilla GUARDADA con `data`: PDF en Base64 + su contenido extraído. */
export const generatePdf = (id: number, data: PdfInput['data'], signal?: AbortSignal) => {
  const body: PdfInput = { data, formats: PDF_FORMATS }
  return apiFetch<PdfOut>(pdfPath(id), { method: 'POST', body: JSON.stringify(body), signal })
}

// ---------- Borradores que no están en la base (archivos locales) ----------
// Mismo render y mismo PDF, pero la plantilla viaja en el cuerpo: la API la sanea y valida como al
// guardar y NO la guarda.
export type Draft = Pick<TemplateInput, 'name' | 'html' | 'variables'>

export const generateDocumentPdf = ({ name, html, variables }: Draft, data: PdfInput['data'], signal?: AbortSignal) => {
  const body: components['schemas']['DocumentPdfInput'] = { name, html, variables, data, formats: PDF_FORMATS }
  return apiFetch<PdfOut>('/api/documents/pdf', { method: 'POST', body: JSON.stringify(body), signal })
}

export const renderDocument = ({ name, html, variables }: Draft, data: RenderInput['data'], signal?: AbortSignal) => {
  const body: components['schemas']['DocumentRenderInput'] = { name, html, variables, data }
  return apiFetch<RenderOut>('/api/documents/render', { method: 'POST', body: JSON.stringify(body), signal })
}

// ---------- Paso 7: vista previa ----------
export type RenderOut = components['schemas']['RenderOut']

/** Como el PDF pero devuelve el HTML relleno: sin Chromium y sin exigir obligatorios. */
export const renderTemplate = (id: number, data: RenderInput['data'], signal?: AbortSignal) =>
  apiFetch<RenderOut>(`/api/templates/${id}/render`, { method: 'POST', body: JSON.stringify({ data }), signal })
