// Word (.docx) o PDF -> plantilla HTML (sin React). Todo ocurre en el NAVEGADOR: el archivo no
// se sube a ningún sitio. Las librerías se cargan con `import()` solo al usarlas.
import { BLANK_TEMPLATE } from './blankTemplate'
import { loadPdfjs, PDF_OPTIONS } from '../../lib/pdfjs'
import { fileToDataUrl, MAX_TEMPLATE_CHARS } from './images'

export type PdfMode = 'text' | 'image'
export type Imported = { html: string; warnings: string[] }

const MAX_IMAGE_PAGES = 15

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Mete el contenido en la hoja de la plantilla base (mismos estilos). */
function inBlankPage(content: string): string {
  return BLANK_TEMPLATE.replace('</style>', '  img { max-width: 100%; }\n</style>').replace(
    /<div class="page">[\s\S]*<\/div>/,
    () => `<div class="page">\n${content}\n</div>`,
  )
}

function checkSize(html: string) {
  if (html.length > MAX_TEMPLATE_CHARS) {
    throw new Error('El documento importado supera 3 MB. Quita imágenes o divide el archivo.')
  }
}

export async function importDocx(file: File): Promise<Imported> {
  const mammoth = (await import('mammoth')).default
  let skipped = 0
  const convertImage = mammoth.images.imgElement(async (image) => {
    try {
      const bytes = await image.readAsArrayBuffer()
      // Mismo camino que «Cargar imagen»: el tipo se verifica por bytes (el `contentType` del DOCX
      // lo escribe quien hizo el archivo) y se reduce si es grande.
      return { src: await fileToDataUrl(new Blob([bytes])) }
    } catch {
      skipped++ // formatos que el navegador no sabe leer (EMF, WMF...)
      return { src: 'data:,' }
    }
  })
  const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, { convertImage }).catch(() => {
    throw new Error('No se pudo leer el Word. ¿Es un archivo .docx válido?')
  })
  const html = inBlankPage(result.value.replace(/<img [^>]*src="data:,"[^>]*>/g, ''))
  checkSize(html)
  return { html, warnings: skipped ? [`${skipped} imagen(es) en un formato no admitido, no válidas o de más de 10 MB no se importaron.`] : [] }
}

async function openPdf(file: File) {
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...PDF_OPTIONS })
  const pdf = await task.promise.catch(() => {
    throw new Error('No se pudo abrir el PDF (¿dañado o con contraseña?).')
  })
  return { pdf, close: () => task.destroy() }
}

export type Piece = { text: string; x: number; y: number; width: number; size: number }
export type Line = { text: string; y: number; size: number; right: number }

/** Un PDF solo guarda letras con posición: aquí se agrupan en líneas por su altura. */
export function toLines(pieces: Piece[]): Line[] {
  const rows: Piece[][] = []
  for (const piece of [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.at(-1)
    if (row && Math.abs(row[0].y - piece.y) < piece.size * 0.5) row.push(piece)
    else rows.push([piece])
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x)
    let text = ''
    let end: number | null = null
    for (const piece of row) {
      // Separados en la página pero sin espacio en el texto: añadirlo.
      if (end !== null && piece.x - end > piece.size * 0.2 && !text.endsWith(' ')) text += ' '
      text += piece.text
      end = piece.x + piece.width
    }
    return { text: text.trim(), y: row[0].y, size: Math.max(...row.map((p) => p.size)), right: end ?? 0 }
  })
}

/** Líneas seguidas -> párrafos; la letra claramente más grande -> título. */
function toBlocks(lines: Line[]): string[] {
  const sizes = lines.map((l) => l.size).sort((a, b) => a - b)
  const normal = sizes[Math.floor(sizes.length / 2)] ?? 12
  const margin = Math.max(0, ...lines.map((l) => l.right))
  const blocks: string[] = []
  let paragraph: Line[] = []
  const flush = () => {
    if (paragraph.length) blocks.push(`<p>${escapeHtml(paragraph.map((l) => l.text).join(' '))}</p>`)
    paragraph = []
  }
  for (const line of lines.filter((l) => l.text !== '')) {
    const previous = paragraph.at(-1)
    if (line.size > normal * 1.25) {
      flush()
      blocks.push(`<h2>${escapeHtml(line.text)}</h2>`)
      continue
    }
    // Párrafo nuevo si hay hueco, o si la línea anterior no llegó al margen (fila, ítem, final).
    if (previous && (previous.y - line.y > line.size * 1.8 || previous.right < margin * 0.85)) flush()
    paragraph.push(line)
  }
  flush()
  return blocks
}

async function pdfAsText(file: File): Promise<Imported> {
  const { pdf, close } = await openPdf(file)
  try {
    const pages: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent()
      const pieces = content.items.flatMap((item) =>
        'str' in item && item.str !== ''
          ? [{ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width, size: item.height || 10 }]
          : [],
      )
      const blocks = toBlocks(toLines(pieces))
      if (blocks.length) pages.push(blocks.join('\n'))
    }
    if (pages.length === 0) throw new Error('El PDF no tiene texto (parece escaneado). Impórtalo «como imagen».')
    const html = inBlankPage(pages.join('\n<div style="break-before: page"></div>\n'))
    checkSize(html)
    return { html, warnings: ['Revisa el texto: tablas y columnas no se conservan en un PDF.'] }
  } finally {
    await close()
  }
}

async function pdfAsImages(file: File): Promise<Imported> {
  const { pdf, close } = await openPdf(file)
  try {
    if (pdf.numPages > MAX_IMAGE_PAGES) throw new Error(`Como imagen se admiten hasta ${MAX_IMAGE_PAGES} páginas.`)
    // Cada hoja reparte el espacio disponible; con muchas páginas se baja la resolución.
    const budget = (MAX_TEMPLATE_CHARS * 0.9) / pdf.numPages
    const sheets: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      let image = ''
      for (const [width, quality] of [[1275, 0.8], [1020, 0.7], [800, 0.6]]) {
        const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        await page.render({ canvas, viewport, background: '#fff' }).promise
        image = canvas.toDataURL('image/jpeg', quality)
        if (image.length <= budget) break
      }
      sheets.push(`<div class="sheet"><img src="${image}" alt="Página ${n}"></div>`)
    }
    const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>Documento</title>
<style>
  @page { size: Letter; margin: 0; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 12px; }
  .sheet { width: 8.5in; height: 10.98in; overflow: hidden; break-after: page; }
  .sheet:last-of-type { break-after: auto; }
  .sheet img { display: block; width: 100%; height: 100%; object-fit: contain; }
</style>
</head>
<body>
${sheets.join('\n')}
</body>
</html>`
    checkSize(html)
    return { html, warnings: [] }
  } finally {
    await close()
  }
}

export const importPdf = (file: File, mode: PdfMode) => (mode === 'text' ? pdfAsText(file) : pdfAsImages(file))
