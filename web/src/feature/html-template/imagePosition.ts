// Posición de una imagen dentro del documento (funciones de DOM, sin React).
// La imagen sigue en el FLUJO del documento (no usa position:absolute): así el PDF pagina bien.

export type Align = 'left' | 'center' | 'right'

export function alignImage(img: HTMLImageElement, align: Align) {
  img.style.float = '' // deja de estar al lado del texto
  img.style.display = 'block'
  img.style.marginLeft = align === 'left' ? '0' : 'auto'
  img.style.marginRight = align === 'right' ? '0' : 'auto'
}

/** La imagen queda a un lado (`side`) y el texto en el otro. */
export function wrapImage(img: HTMLImageElement, side: 'left' | 'right') {
  const box = img.closest<HTMLElement>('[data-pdf-header], [data-pdf-footer]')
  // Un float solo rodea lo que viene DESPUÉS de él: va al principio de su caja o de su párrafo.
  // Suelta en el cuerpo, se queda donde está y la rodea lo que sigue.
  ;(box ?? img.closest('p, h1, h2, h3, h4, h5, h6, li, td, th'))?.prepend(img)
  img.style.float = side
  img.style.display = ''
  img.style.margin = side === 'left' ? '0 12px 8px 0' : '0 0 8px 12px'
  // Que un <img> grande no ocupe todo el ancho y deje el texto debajo.
  if (!img.style.width) img.style.width = '25%'
  if (!box) return
  box.style.display = 'flow-root' // la caja crece hasta cubrir la imagen
  box.style.textAlign = side === 'left' ? 'right' : 'left'
}

/** Dónde está la imagen ahora (para marcar el botón activo). */
export function readPlace(img: HTMLImageElement): { align: Align; beside: boolean } {
  const { float, marginLeft, marginRight } = img.style
  if (float === 'left' || float === 'right') return { align: float, beside: true }
  const align = marginLeft === 'auto' ? (marginRight === 'auto' ? 'center' : 'right') : 'left'
  return { align, beside: false }
}

// Elementos que admiten una imagen como un bloque más.
const CONTAINERS = new Set(['BODY', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER'])

// Hermano real: se saltan las etiquetas que añade la vista Diseño.
function sibling(el: Element, step: -1 | 1): Element | null {
  let next = step < 0 ? el.previousElementSibling : el.nextElementSibling
  while (next && (next.hasAttribute('data-design-ui') || next.tagName === 'STYLE')) {
    next = step < 0 ? next.previousElementSibling : next.nextElementSibling
  }
  return next
}

/** Sube (-1) o baja (1) la imagen un bloque. */
export function moveImage(img: HTMLImageElement, step: -1 | 1) {
  const place = (target: Element) => (step < 0 ? target.before(img) : target.after(img))

  const table = img.closest('table')
  if (table) return place(table) // en una tabla: sale entera (no puede ir entre filas)

  // Dentro de un párrafo o título: primero sale de él.
  let text: Element | null = null
  for (let el = img.parentElement; el && !CONTAINERS.has(el.tagName); el = el.parentElement) text = el
  if (text) return place(text)

  const parent = img.parentElement!
  const next = sibling(img, step)
  if (next) {
    // Si el vecino es una caja con contenido (la "hoja"), entrar en ella, no saltarla.
    if (CONTAINERS.has(next.tagName) && next.children.length > 0) {
      return step < 0 ? next.append(img) : next.prepend(img)
    }
    return place(next)
  }
  // En el borde: salir de la caja, salvo que sea la hoja (hija directa del <body>).
  if (parent.tagName !== 'BODY' && parent.parentElement?.tagName !== 'BODY') place(parent)
}
