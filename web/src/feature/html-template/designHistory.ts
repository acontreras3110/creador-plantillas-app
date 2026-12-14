// Deshacer / rehacer de la vista Diseño.
//
// ❌ El Ctrl+Z nativo solo conoce lo que hizo el navegador (escribir, execCommand). Un <span>
//    puesto a mano no entra en su pila: deshacer lo ignoraba o mezclaba estados.
// ✅ Pila propia de COPIAS del <body> (cloneNode: exactas, con comentarios hb: y chips; las
//    imágenes data: no se duplican en memoria) + la posición del cursor como "ruta de hijos".
// Cada paso guarda DOS cursores: dónde estaba antes del cambio (para deshacer) y dónde quedó
// después (para rehacer). ❌ Sin cursor, el navegador lo manda al inicio de <body>: lo tecleado
// quedaba fuera de la hoja y salía en el PDF.

type Point = { path: number[]; offset: number }
type Selected = { start: Point; end: Point } | null
type Entry = { body: Node; before: Selected; after: Selected }

const MAX_ENTRIES = 100

function pointOf(body: Node, node: Node, offset: number): Point | null {
  const path: number[] = []
  let current: Node | null = node
  while (current && current !== body) {
    const parent: Node | null = current.parentNode
    if (!parent) return null
    path.unshift(Array.prototype.indexOf.call(parent.childNodes, current))
    current = parent
  }
  return current ? { path, offset } : null
}

function selectionOf(body: HTMLElement): Selected {
  const selection = body.ownerDocument.getSelection()
  if (!selection?.rangeCount) return null
  const range = selection.getRangeAt(0)
  const start = pointOf(body, range.startContainer, range.startOffset)
  const end = pointOf(body, range.endContainer, range.endOffset)
  return start && end ? { start, end } : null
}

function copyOf(body: HTMLElement): Node {
  const copy = body.cloneNode(true) as HTMLElement
  copy.querySelectorAll('[data-design-selected]').forEach((el) => el.removeAttribute('data-design-selected'))
  return copy
}

/** La selección guardada sobre el documento repuesto; null = ya no se puede reconstruir. */
function rangeOf(body: HTMLElement, selected: Selected): Range | null {
  if (!selected) return null
  const range = body.ownerDocument.createRange()
  for (const [set, { path, offset }] of [['setStart', selected.start], ['setEnd', selected.end]] as const) {
    const node = path.reduce<Node | undefined>((parent, i) => parent?.childNodes[i], body)
    if (!node) return null
    const length = node.nodeType === 3 ? (node as Text).length : node.childNodes.length
    range[set](node, Math.min(offset, length))
  }
  return range
}

// Un cursor suelto en <body> (fuera de la hoja) no sirve: lo escrito ahí sale en el PDF.
function isLoose(body: HTMLElement, { collapsed, startContainer: node }: Range) {
  return collapsed && (node === body || (node.parentNode === body && !node.textContent?.trim()))
}

/** Inicio del primer texto de la hoja (mejor que no sea encabezado ni pie). */
function firstCaret(body: HTMLElement): Range | null {
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  const texts: Node[] = []
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node.textContent?.trim() && !node.parentElement?.closest('style, script, [data-design-ui], [data-hb]')) texts.push(node)
  }
  const target =
    texts.find((t) => !t.parentElement?.closest('[data-pdf-header], [data-pdf-footer]')) ??
    texts[0] ??
    body.querySelector('p, h1, h2, h3, li, td, th, div:not([data-page-break])')
  if (!target) return null
  const range = body.ownerDocument.createRange()
  range.setStart(target, 0)
  return range
}

export function createHistory(body: HTMLElement) {
  let entries: Entry[] = [{ body: copyOf(body), before: null, after: null }]
  let index = 0
  let marked: Selected = null // cursor justo antes del cambio en curso

  function restore(entry: Entry, selected: Selected) {
    body.replaceChildren(...entry.body.cloneNode(true).childNodes)
    let range = rangeOf(body, selected)
    if (!range || isLoose(body, range)) range = firstCaret(body)
    if (!range) return
    const selection = body.ownerDocument.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }

  return {
    /** Guarda el estado actual (si cambió) y descarta lo que se podía rehacer. */
    record() {
      const copy = copyOf(body)
      const before = marked ?? entries[index]!.after
      marked = null
      if (copy.isEqualNode(entries[index]!.body)) return
      entries = [...entries.slice(0, index + 1), { body: copy, before, after: selectionOf(body) }].slice(-MAX_ENTRIES)
      index = entries.length - 1
    },
    /** Antes de un cambio: al deshacerlo, el cursor vuelve a donde está ahora. */
    mark() {
      marked = selectionOf(body)
    },
    /** -1 = deshacer, 1 = rehacer. false = no hay más. */
    step(direction: -1 | 1): boolean {
      const target = entries[index + direction]
      if (!target) return false
      const selected = direction === -1 ? entries[index]!.before : target.after
      index += direction
      marked = null
      restore(target, selected)
      return true
    },
  }
}

export type DesignHistory = ReturnType<typeof createHistory>
