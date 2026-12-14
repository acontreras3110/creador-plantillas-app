// Orquesta la comparación: valida los archivos, los abre con pdf.js, y página a página
// extrae el texto, la dibuja, compara y GUARDA solo lo pequeño (PNG comprimidos).
// Todo ocurre en el navegador: los PDF no se suben a ningún sitio.
import { loadPdfjs, PDF_OPTIONS, type Pdfjs } from '../../lib/pdfjs'
import { toLines } from '../html-template/importDocument'
import { diffRasters, blankRaster, type Raster } from './pixelDiff'
import { diffText, type Segment } from './textDiff'

export const MAX_BYTES = 20 * 1024 * 1024
export const MAX_PAGES = 100

// Escala de dibujo: 1.75 (≈ 126 dpi, para ver una página sola a lo ancho sin que se emborrone) y,
// si la página es enorme, se reduce para que el lado mayor no pase de 1600 px (un canvas gigante
// agota la memoria).
const SCALE = 1.75
const MAX_SIDE_PX = 1600

export type PageResult = {
  page: number
  existsA: boolean
  existsB: boolean
  segments: Segment[]
  textChanges: number
  textGaveUp: boolean
  percent: number
  sizeDiffers: boolean
  /** Tamaño en píxeles del lienzo común, solo informativo. */
  sizeLabel: string
  imageA: Blob
  imageB: Blob
  imageDiff: Blob
}

export type CompareResult = {
  pagesA: number
  pagesB: number
  noTextA: boolean
  noTextB: boolean
  pages: PageResult[]
  textChanges: number
  nameA: string
  nameB: string
}

export type Progress = { done: number; total: number; label: string }

/** Error con mensaje listo para mostrar al usuario. */
export class CompareError extends Error {}

/** Primera ojeada barata: tipo (si lo hay), tamaño y cabecera `%PDF-` (el tipo lo pone el navegador, no basta). */
export async function validateFile(file: File, label: string): Promise<void> {
  // Windows a veces entrega type '' para un PDF válido: lo fiable es la cabecera, no el tipo.
  if (file.type !== '' && file.type !== 'application/pdf') throw new CompareError(`${label}: solo se admiten archivos PDF.`)
  if (file.size === 0) throw new CompareError(`${label}: el archivo está vacío.`)
  if (file.size > MAX_BYTES) {
    throw new CompareError(`${label}: pesa ${(file.size / 1048576).toFixed(1)} MB y el máximo es ${MAX_BYTES / 1048576} MB.`)
  }
  const head = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer())
  if (!head.includes('%PDF-')) throw new CompareError(`${label}: no parece un PDF (falta la cabecera %PDF-).`)
}

type Loaded = Awaited<ReturnType<typeof openPdf>>

async function openPdf(pdfjs: Pdfjs, file: File, label: string, signal: AbortSignal) {
  // Sin `url`: pdf.js no hace ninguna petición de red; los bytes ya están en memoria.
  // (pdf.js 6 ya no evalúa código ni ejecuta scripts del PDF: no hay opciones que apagar.)
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...PDF_OPTIONS })
  // Cancelar de verdad: destroy() rechaza la promesa pendiente y libera el worker.
  signal.addEventListener('abort', () => void task.destroy(), { once: true })
  try {
    const doc = await task.promise
    return { doc, task }
  } catch (error) {
    void task.destroy()
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new CompareError(`${label}: el PDF está protegido con contraseña; quítala y vuelve a intentarlo.`)
    }
    throw new CompareError(`${label}: no se pudo abrir el PDF (¿dañado?).`)
  }
}

/** Texto de una página: cada trozo + salto de línea cuando pdf.js marca fin de línea. */
async function pageText(loaded: Loaded | null, n: number): Promise<string> {
  if (!loaded || n > loaded.doc.numPages) return ''
  const page = await loaded.doc.getPage(n)
  const content = await page.getTextContent()
  page.cleanup()
  // Los items vienen en el orden del flujo del PDF, no de lectura: se agrupan por línea y se ordenan
  // por posición (misma lógica que el importador).
  const pieces = content.items.flatMap((item) =>
    'str' in item && item.str !== ''
      ? [{ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width, size: item.height || 10 }]
      : [],
  )
  return toLines(pieces)
    .map((l) => l.text)
    .join('\n')
    .normalize('NFC')
}

async function pageSize(loaded: Loaded | null, n: number): Promise<{ w: number; h: number }> {
  if (!loaded || n > loaded.doc.numPages) return { w: 0, h: 0 }
  const page = await loaded.doc.getPage(n)
  const view = page.getViewport({ scale: 1 })
  page.cleanup()
  return { w: view.width, h: view.height }
}

/** Dibuja UNA página y libera el canvas enseguida. */
async function renderRaster(loaded: Loaded | null, n: number, scale: number, signal: AbortSignal): Promise<Raster | null> {
  if (!loaded || n > loaded.doc.numPages) return null
  const page = await loaded.doc.getPage(n)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(viewport.width))
  canvas.height = Math.max(1, Math.ceil(viewport.height))
  let renderTask: ReturnType<typeof page.render> | null = null
  const cancel = () => renderTask?.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new CompareError('El navegador no pudo crear un lienzo para dibujar la página.')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    renderTask = page.render({ canvas, canvasContext: ctx, viewport })
    if (signal.aborted) renderTask.cancel() // abortó justo antes de crear la tarea
    await renderTask.promise
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return { data: img.data, width: img.width, height: img.height }
  } finally {
    signal.removeEventListener('abort', cancel)
    page.cleanup()
    canvas.width = 0 // libera la memoria del bitmap
    canvas.height = 0
  }
}

async function rasterToBlob(r: Raster): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = r.width
  canvas.height = r.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new CompareError('El navegador no pudo crear un lienzo para la imagen.')
  ctx.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  canvas.width = 0
  canvas.height = 0
  if (!blob) throw new CompareError('No se pudo generar la imagen de la página.')
  return blob
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

export async function comparePdfs(
  fileA: File,
  fileB: File,
  signal: AbortSignal,
  onProgress: (p: Progress) => void,
): Promise<CompareResult> {
  onProgress({ done: 0, total: 1, label: 'Comprobando archivos…' })
  await validateFile(fileA, 'PDF A')
  await validateFile(fileB, 'PDF B')
  signal.throwIfAborted()

  const pdfjs = await loadPdfjs()
  let a: Loaded | null = null
  let b: Loaded | null = null
  try {
    a = await openPdf(pdfjs, fileA, 'PDF A', signal)
    b = await openPdf(pdfjs, fileB, 'PDF B', signal)
    signal.throwIfAborted()
    const pagesA = a.doc.numPages
    const pagesB = b.doc.numPages
    for (const [label, n] of [['PDF A', pagesA], ['PDF B', pagesB]] as const) {
      if (n > MAX_PAGES) throw new CompareError(`${label}: tiene ${n} páginas y el máximo es ${MAX_PAGES}.`)
    }

    const total = Math.max(pagesA, pagesB)
    const pages: PageResult[] = []
    let textA = 0
    let textB = 0
    for (let n = 1; n <= total; n++) {
      onProgress({ done: n - 1, total, label: `Comparando página ${n} de ${total}…` })
      await tick() // deja pintar el progreso entre páginas
      signal.throwIfAborted()

      const [ta, tb] = [await pageText(a, n), await pageText(b, n)]
      textA += ta.trim().length
      textB += tb.trim().length
      const text = diffText(ta, tb)

      const [sa, sb] = [await pageSize(a, n), await pageSize(b, n)]
      const side = Math.max(sa.w, sa.h, sb.w, sb.h, 1)
      const scale = Math.min(SCALE, MAX_SIDE_PX / side)
      // De una en una: A, luego B (cada canvas se libera dentro de renderRaster).
      const ra = await renderRaster(a, n, scale, signal)
      signal.throwIfAborted()
      const rb = await renderRaster(b, n, scale, signal)
      signal.throwIfAborted()
      const w = Math.max(ra?.width ?? 0, rb?.width ?? 0)
      const h = Math.max(ra?.height ?? 0, rb?.height ?? 0)
      const px = diffRasters(ra ?? blankRaster(w, h), rb ?? blankRaster(w, h))
      pages.push({
        page: n,
        existsA: ra !== null,
        existsB: rb !== null,
        segments: text.segments,
        textChanges: text.changes,
        textGaveUp: text.gaveUp,
        percent: px.percent,
        sizeDiffers: ra !== null && rb !== null && px.sizeDiffers,
        sizeLabel: `${w}×${h} px`,
        imageA: await rasterToBlob(px.a),
        imageB: await rasterToBlob(px.b),
        imageDiff: await rasterToBlob(px.diff),
      })
    }
    onProgress({ done: total, total, label: 'Listo' })
    return {
      pagesA,
      pagesB,
      noTextA: textA === 0,
      noTextB: textB === 0,
      pages,
      textChanges: pages.reduce((sum, p) => sum + p.textChanges, 0),
      nameA: fileA.name,
      nameB: fileB.name,
    }
  } catch (error) {
    // Un destroy()/cancel() por abortar rechaza con errores de pdf.js: aquí son UNA cancelación.
    if (signal.aborted) throw new DOMException('Comparación cancelada', 'AbortError')
    throw error
  } finally {
    void a?.task.destroy()
    void b?.task.destroy()
  }
}

export function noTextMessage(r: CompareResult): string {
  if (r.noTextA && r.noTextB) return 'Ninguno de los dos PDF tiene texto (parecen escaneados): no se puede comparar el texto.'
  return `${r.noTextA ? 'El PDF A' : 'El PDF B'} no tiene capa de texto (parece escaneado): el diff de texto no es fiable.`
}
