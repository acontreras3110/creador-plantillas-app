// Imágenes de la plantilla. El PDF se genera SIN RED, así que una imagen por URL no sale:
// la imagen tiene que viajar DENTRO del HTML, como `data:image/...;base64,...`.
//
// Funciones sin React: leer + reducir un archivo, y detectar/reemplazar imágenes externas.

import { sniffImage, svgProblem, type SniffedImage } from './imageSniff'

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml'

// La API limita el HTML completo (schemas.ts): cada imagen debe ser razonablemente pequeña.
export const MAX_TEMPLATE_CHARS = 3_000_000 // el mismo límite que la API
export const MAX_INPUT_IMAGE_BYTES = 10 * 1024 * 1024 // tope del archivo de entrada (antes de reducirlo)
const MAX_SIDE =1600 // px: de sobra para el ancho de una hoja Carta
const MAX_DATA_URL = 700_000 // caracteres (~500 KB de imagen)

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'))
    reader.readAsDataURL(blob)
  })
}

const NOT_AN_IMAGE = 'El archivo no es una imagen válida (PNG, JPEG, GIF, WebP o SVG).'
const ALLOWED = IMAGE_ACCEPT.split(',')

/**
 * Tipo REAL de la imagen según sus bytes. ❌ Confiar en `file.type`: sale de la extensión, así que
 * un `.php` renombrado a `.jpg` pasaría. ✅ Se mira el contenido y manda el tipo detectado.
 */
async function verifyImage(file: Blob): Promise<SniffedImage> {
  let type = sniffImage(new Uint8Array(await file.slice(0, 64).arrayBuffer()))
  // Un SVG puede llevar un prólogo largo (comentarios): se vuelve a mirar con el texto entero.
  if (!type && file.size <= MAX_DATA_URL) type = sniffImage(new Uint8Array(await file.arrayBuffer()))
  if (!type || !ALLOWED.includes(type)) throw new Error(NOT_AN_IMAGE)
  if (type === 'image/svg+xml') {
    if (file.size > MAX_DATA_URL) throw new Error('El SVG es demasiado grande (máx. ~500 KB).')
    // El motivo REAL (misma política que la API): no siempre son «scripts o enlaces externos».
    const problem = svgProblem(await file.text())
    if (problem) throw new Error(`El SVG no se puede usar: ${problem}.`)
  }
  return type
}

/** Archivo -> data URL. Si es grande, se reduce con un <canvas> antes de incrustarlo. */
export async function fileToDataUrl(file: Blob): Promise<string> {
  // Antes de leer nada: `size` no carga el archivo en memoria.
  if (file.size > MAX_INPUT_IMAGE_BYTES) throw new Error('La imagen supera 10 MB.')
  const type = await verifyImage(file)
  // El MIME del data: es el REAL, no el que declaró el navegador.
  const read = await readAsDataUrl(file)
  const original = `data:${type};base64,${read.slice(read.indexOf(',') + 1)}`
  if (original.length <= MAX_DATA_URL) return original

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(NOT_AN_IMAGE)
  })
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()

  // JPG sigue como JPG. El resto puede tener transparencia: PNG y, si no cabe, WebP.
  const types = type === 'image/jpeg' ? ['image/jpeg'] : ['image/png', 'image/webp']
  for (const out of types) {
    const url = canvas.toDataURL(out, 0.85)
    if (url.length <= MAX_DATA_URL) return url
  }
  throw new Error('La imagen sigue siendo demasiado grande. Redúcela antes de subirla.')
}

const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** Etiqueta <img> lista para insertar en el cursor. */
export function imageTag(dataUrl: string, fileName: string): string {
  const alt = fileName.replace(/\.[^.]+$/, '').replace(/[{}]/g, '') // sin {{ }}: no crear comodines
  return `<img src="${dataUrl}" alt="${escapeAttr(alt)}" style="max-width: 100%">`
}

// `data:` ya va dentro; `#id` es del propio documento; `{{x}}` se decide al rellenar.
const isExternal = (url: string) => url !== '' && !/^(data:|#)/i.test(url) && !url.includes('{{')

const CSS_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/gi

/** Imágenes que la plantilla pide por URL o ruta (en <img> o en CSS): no saldrán en el PDF. */
export function findExternalImages(html: string): string[] {
  // DOMParser crea un documento inerte: no descarga nada ni ejecuta nada.
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const found = new Set<string>()
  doc.querySelectorAll('img[src]').forEach((img) => found.add(img.getAttribute('src')?.trim() ?? ''))
  const css = [
    ...[...doc.querySelectorAll('style')].map((el) => el.textContent ?? ''),
    ...[...doc.querySelectorAll('[style]')].map((el) => el.getAttribute('style') ?? ''),
  ]
  for (const text of css) {
    // Las fuentes (@font-face) también usan url(), pero no son imágenes.
    for (const match of text.replace(/@font-face\s*\{[^}]*\}/gi, '').matchAll(CSS_URL)) found.add(match[2].trim())
  }
  return [...found].filter(isExternal)
}

/** Cambia una URL por la imagen incrustada en todos los sitios del HTML donde aparece. */
export function replaceImageUrl(html: string, url: string, dataUrl: string): string {
  // En el código fuente un "&" puede estar escrito como "&amp;".
  const variants = [...new Set([url, url.replace(/&/g, '&amp;')])]
  return variants.reduce((out, variant) => {
    const literal = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // Delimitada: así "logo.png" no reemplaza también parte de "mi-logo.png?v=2".
    const delimited = new RegExp(`(?<=["'(=]\\s*)${literal}(?=\\s*["')>\\s])`, 'g')
    return out.replace(delimited, () => dataUrl)
  }, html)
}
