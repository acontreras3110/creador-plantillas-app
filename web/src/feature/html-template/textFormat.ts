// Formato de texto de la vista Diseño: DOM puro sobre el documento del iframe, sin React.
//
// ❌ execCommand('fontSize' | 'fontName' | 'foreColor' | 'formatBlock' | 'insertUnorderedList'):
//    genera <font>, mete <ul> dentro de <p>, mueve chips y no admite puntos (pt).
// ✅ <span style> / style del bloque, tocando SOLO la propiedad pedida. Reglas que no se rompen:
//    - el chip ({{x}}) es indivisible; su estilo va en un span que lo envuelve (el del chip se
//      pierde al serializar, porque el chip vuelve a ser texto "{{x}}");
//    - un envoltorio nunca cruza un comentario hb: ({{#each}}, {{#if}}), una celda ni un bloque;
//    - si el span ya existe y cubre justo el texto, se reutiliza (no se anidan sin fin).

export type BlockTag = 'p' | 'h1' | 'h2' | 'h3'
export type ListTag = 'ul' | 'ol'
export type InlineProp = 'font-size' | 'font-family' | 'color'
export type BlockProp = 'line-height' | 'text-align'

// Fuentes que se ven IGUAL en el PDF: el contenedor (Linux) tiene Liberation, con las mismas
// métricas que Arial, Times New Roman y Courier New (comprobado con fc-list / fc-match).
export const FONTS = [
  { name: 'Arial', stack: "Arial, 'Liberation Sans', Helvetica, sans-serif", match: ['arial', 'helvetica', 'liberation sans'] },
  { name: 'Times New Roman', stack: "'Times New Roman', 'Liberation Serif', Times, serif", match: ['times new roman', 'times', 'liberation serif'] },
  { name: 'Courier New', stack: "'Courier New', 'Liberation Mono', Courier, monospace", match: ['courier new', 'courier', 'liberation mono'] },
]

export const MIN_SIZE = 6
export const MAX_SIZE = 96

// Lo que la barra PINTA. '' / null = varios valores distintos (o nada).
export type FormatState = {
  bold: boolean
  italic: boolean
  underline: boolean
  block: BlockTag | ''
  font: string // nombre de la fuente (la primera de font-family)
  size: number | null // en pt
  color: string // #rrggbb
  lineHeight: string // multiplicador: "1.5"
  align: string // left | center | right | justify
  list: ListTag | ''
}

export const EMPTY_FORMAT: FormatState = {
  bold: false,
  italic: false,
  underline: false,
  block: '',
  font: '',
  size: null,
  color: '#000000',
  lineHeight: '',
  align: '',
  list: '',
}

// ---------- Utilidades de DOM (nodeType y no instanceof: el iframe tiene sus constructores) ----------

const INLINE = new Set('SPAN B I U S STRONG EM FONT SMALL BIG SUB SUP A MARK ABBR CODE STRIKE DEL INS LABEL'.split(' '))
const BLOCKS = new Set(
  'P H1 H2 H3 H4 H5 H6 LI TD TH DIV PRE BLOCKQUOTE SECTION ARTICLE HEADER FOOTER MAIN NAV ASIDE CAPTION ADDRESS DT DD FIGURE FIGCAPTION BODY'.split(' '),
)
const STRUCTURES = new Set('TABLE TBODY THEAD TFOOT TR COLGROUP UL OL DL'.split(' '))
const HIDDEN = 'style, script, title, template, [data-design-ui]'

export const isElement = (n: Node | null): n is HTMLElement => n?.nodeType === 1
export const isText = (n: Node | null): n is Text => n?.nodeType === 3
const isChip = (n: Node | null) => isElement(n) && n.matches('span[data-hb]')
const isInline = (n: Node | null): n is HTMLElement => isElement(n) && INLINE.has(n.tagName) && !isChip(n) && !n.matches(HIDDEN)
const isBlank = (n: Node) => isText(n) && !n.data.trim()

/** El chip (o nodo) como "hoja": si el punto está dentro de un chip, el chip entero. */
function chipOf(node: Node): Element | null {
  return (isElement(node) ? node : node.parentElement)?.closest('span[data-hb]') ?? null
}

// ---------- style="" como TEXTO ----------

// ❌ el.style.fontSize = ...: el navegador reescribe TODO el atributo (p. ej. "#222" pasa a
//    "rgb(34, 34, 34)"). ✅ Se quita/añade solo la declaración pedida; el resto queda igual.
const DECLARATION = /(?:"[^"]*"|'[^']*'|\((?:"[^"]*"|'[^']*'|[^)])*\)|[^;"'(])+/g

export function setStyle(el: Element, prop: string, value: string | null) {
  const current = el.getAttribute('style') ?? ''
  const declarations = (current.match(DECLARATION) ?? []).map((d) => d.trim()).filter(Boolean)
  const kept = declarations.filter((d) => d.slice(0, d.indexOf(':')).trim().toLowerCase() !== prop)
  if (value === null && kept.length === declarations.length) return
  if (value !== null) kept.push(`${prop}: ${value}`) // al final: gana a un atajo previo (font:)
  if (kept.length) el.setAttribute('style', `${kept.join('; ')};`)
  else el.removeAttribute('style')
}

export function unwrap(el: Element) {
  el.replaceWith(...el.childNodes)
}

const isBareSpan = (el: Element) => el.tagName === 'SPAN' && el.attributes.length === 0

/** Quita `props` de los descendientes (si no, ganarían al valor nuevo del contenedor). */
function stripDescendants(root: Element, props: string[]) {
  for (const el of root.querySelectorAll('[style]')) {
    if (el.matches('[data-design-ui]')) continue
    props.forEach((p) => setStyle(el, p, null))
    if (isBareSpan(el)) unwrap(el)
  }
}

// ---------- Hojas seleccionadas (textos y chips) ----------

/** Texto que se ve y que admite un <span> alrededor. */
function isStylable(text: Text) {
  const parent = text.parentElement
  if (!parent || STRUCTURES.has(parent.tagName) || !text.data) return false
  if (text.data.trim()) return true
  // Espacio suelto: solo cuenta entre dos elementos en línea (p. ej. entre dos chips).
  const inline = (n: Node | null) => isInline(n) || isChip(n) || (isText(n) && !!n.data.trim())
  return inline(text.previousSibling) && inline(text.nextSibling)
}

export function walkLeaves(node: Node, visit: (leaf: Node) => void) {
  if (isChip(node)) return visit(node)
  if (isText(node)) {
    if (isStylable(node)) visit(node)
    return
  }
  if (!isElement(node) || node.matches(HIDDEN)) return
  node.childNodes.forEach((child) => walkLeaves(child, visit))
}

/** Textos y chips que la selección toca de verdad (no los que solo roza en el borde). */
export function leavesIn(doc: Document, range: Range): Node[] {
  const leaves: Node[] = []
  if (range.collapsed) return leaves
  const root = chipOf(range.commonAncestorContainer) ?? range.commonAncestorContainer
  walkLeaves(root, (leaf) => {
    const own = doc.createRange()
    if (isChip(leaf)) own.selectNode(leaf)
    else own.selectNodeContents(leaf)
    // inicio de la selección < fin de la hoja  Y  fin de la selección > inicio de la hoja
    if (range.compareBoundaryPoints(Range.END_TO_START, own) < 0 && range.compareBoundaryPoints(Range.START_TO_END, own) > 0)
      leaves.push(leaf)
  })
  return leaves
}

/** Parte los textos de los extremos para que las hojas queden exactamente dentro. */
export function splitLeaves(doc: Document, source: Range): Node[] {
  const range = source.cloneRange()
  const startChip = chipOf(range.startContainer)
  if (startChip) range.setStartBefore(startChip)
  const endChip = chipOf(range.endContainer)
  if (endChip) range.setEndAfter(endChip)

  const { startContainer, startOffset, endContainer, endOffset } = range
  // Primero el final: partir ahí no mueve el inicio.
  if (isText(endContainer) && endOffset > 0 && endOffset < endContainer.length) {
    endContainer.splitText(endOffset)
    range.setEnd(endContainer, endOffset)
  }
  if (isText(startContainer) && startOffset > 0 && startOffset < startContainer.length) {
    const sameNode = range.endContainer === startContainer
    const end = range.endOffset
    const rest = startContainer.splitText(startOffset)
    range.setStart(rest, 0)
    if (sameNode) range.setEnd(rest, end - startOffset)
  }
  return leavesIn(doc, range)
}

// Un elemento en línea está "cubierto" si todo su contenido visible está seleccionado.
function isCovered(el: Element, leaves: Set<Node>): boolean {
  return [...el.childNodes].every((child) => {
    if (leaves.has(child)) return true
    if (isText(child)) return !child.data
    if (isInline(child)) return isCovered(child, leaves)
    return !isElement(child) || child.tagName === 'BR' || child.matches(HIDDEN) // comentarios: sí
  })
}

/** Sube cada hoja hasta el elemento en línea más externo que quede cubierto, y agrupa hermanos. */
export function runsOf(leaves: Node[]): Node[][] {
  const set = new Set(leaves)
  const units: Node[] = []
  for (const leaf of leaves) {
    let unit = leaf
    while (isInline(unit.parentNode) && isCovered(unit.parentNode, set)) unit = unit.parentNode
    if (units.at(-1) !== unit) units.push(unit)
  }
  const runs: Node[][] = []
  for (const unit of units) {
    const run = runs.at(-1)
    if (run && run.at(-1)!.nextSibling === unit) run.push(unit)
    else runs.push([unit])
  }
  return runs
}

export function wrap(doc: Document, nodes: Node[], tag: string): HTMLElement {
  const wrapper = doc.createElement(tag)
  nodes[0]!.parentNode!.insertBefore(wrapper, nodes[0]!)
  wrapper.append(...nodes)
  return wrapper
}

export const computed = (el: Element) => el.ownerDocument.defaultView!.getComputedStyle(el)

/** Aplica la propiedad a las hojas (ya partidas). */
function styleLeaves(doc: Document, leaves: Node[], prop: InlineProp, value: string) {
  for (const run of runsOf(leaves)) {
    run.forEach((node) => {
      if (isInline(node)) stripDescendants(node, [prop])
    })
    const [first] = run
    const parent = first!.parentNode
    let target: HTMLElement
    if (run.length === 1 && isInline(first!) && first.tagName === 'SPAN') target = first
    else if (isInline(parent) && parent.tagName === 'SPAN' && [...parent.childNodes].every((n) => run.includes(n)))
      target = parent
    else target = wrap(doc, run, 'span')
    // Los del tramo que ya traían la propiedad (un span interior) también ganarían: fuera.
    for (const node of run) {
      if (node === target || !isInline(node)) continue
      setStyle(node, prop, null)
      if (isBareSpan(node)) unwrap(node)
    }
    setStyle(target, prop, value)
  }
  // Una clase o etiqueta intermedia (<small>, .nota) puede seguir mandando: se fija en ella.
  for (const leaf of leaves) {
    const holder = leaf.parentElement!
    const styled = holder.closest(`[style*="${prop}"]`)
    if (styled && computed(holder).getPropertyValue(prop) !== computed(styled).getPropertyValue(prop))
      setStyle(holder, prop, value)
  }
}

// ---------- Número / viñeta ----------

// ❌ El número y la viñeta heredan del <li>, no del <span> del texto: quedaban chicos.
// ✅ Si TODO el texto de la viñeta comparte fuente, tamaño o color, se copia al <li>.
const MARKER_PROPS: InlineProp[] = ['font-size', 'font-family', 'color']

/** Valor de `prop` tal cual está escrito en style="" (el.style lo reescribiría). */
export function styleOf(el: Element, prop: string): string | undefined {
  for (const declaration of (el.getAttribute('style') ?? '').match(DECLARATION) ?? []) {
    const colon = declaration.indexOf(':')
    if (declaration.slice(0, colon).trim().toLowerCase() === prop) return declaration.slice(colon + 1).trim()
  }
}

const itemsOf = (leaves: Node[]) => new Set(leaves.map((leaf) => leaf.parentElement!.closest('li')).filter((li) => li !== null))

/** Textos y chips de ESTA viñeta: los de sus sublistas son de otras viñetas. */
function ownLeaves(li: Element): Node[] {
  const leaves: Node[] = []
  walkLeaves(li, (leaf) => {
    if (leaf.parentElement!.closest('li') === li) leaves.push(leaf)
  })
  return leaves
}

export function syncMarker(li: Element) {
  const leaves = ownLeaves(li)
  if (!leaves.length) return
  for (const prop of MARKER_PROPS) {
    const values = leaves.map((leaf) => {
      let el = leaf.parentElement!
      while (el !== li && styleOf(el, prop) === undefined) el = el.parentElement!
      return styleOf(el, prop)
    })
    const value = same(values)
    if (value !== undefined) setStyle(li, prop, value)
  }
}

// ❌ text-align mueve el texto, pero el número o la viñeta quedan fuera, pegados a la izquierda.
// ✅ Centrado o a la derecha: list-style-position: inside, y viajan junto al texto.
export function alignMarker(li: Element) {
  const align = styleOf(li, 'text-align')
  if (align === undefined) return
  // Con un bloque dentro (<p>, sublista), "inside" dejaría el número solo en su línea.
  const inside = (align === 'center' || align === 'right') && !hasBlockChild(li)
  if (inside) setStyle(li, 'list-style-position', 'inside')
  else if (styleOf(li, 'list-style-position') === 'inside') setStyle(li, 'list-style-position', null)
}

function rangeAround(doc: Document, leaves: Node[]): Range {
  const range = doc.createRange()
  const first = leaves[0]!
  const last = leaves.at(-1)!
  if (isText(first)) range.setStart(first, 0)
  else range.setStartBefore(first)
  if (isText(last)) range.setEnd(last, last.length)
  else range.setEndAfter(last)
  return range
}

// ---------- Sangría al entrar y salir de una lista (ver indent.ts) ----------

/** Pasa la sangría añadida (margin-left + data-sangria) de `from` a `to`. */
function moveIndent(from: Element, to: Element) {
  setStyle(to, 'margin-left', styleOf(from, 'margin-left') ?? null)
  to.setAttribute('data-sangria', from.getAttribute('data-sangria')!)
  setStyle(from, 'margin-left', from.getAttribute('data-sangria-base'))
  from.removeAttribute('data-sangria')
  from.removeAttribute('data-sangria-base')
}

// ❌ Párrafos sangrados -> <li> sangrados: Enter clona el margen y cada sublista lo vuelve a sumar.
// ✅ Si todos comparten sangría, es de la LISTA.
function liftIndent(list: Element) {
  const items = [...list.children]
  const keys = items.map((li) => (li.hasAttribute('data-sangria') ? styleOf(li, 'margin-left') : undefined))
  if (keys[0] === undefined || !keys.every((key) => key === keys[0])) return
  moveIndent(items[0]!, list)
  items.slice(1).forEach((li) => {
    setStyle(li, 'margin-left', li.getAttribute('data-sangria-base'))
    li.removeAttribute('data-sangria')
    li.removeAttribute('data-sangria-base')
  })
}

// ---------- Bloques ----------

// Un bloque es un elemento (<p>, <td>...) o, si ese elemento mezcla texto suelto con otros
// bloques (la hoja <div class="page">), el TRAMO de texto suelto donde está el punto.
export type Block = { el: HTMLElement; run?: undefined } | { el?: undefined; run: Node[] }

const hasBlockChild = (el: Element) => [...el.children].some((c) => BLOCKS.has(c.tagName) || STRUCTURES.has(c.tagName))

const breaksRun = (n: Node) =>
  n.nodeType === 8 || (isElement(n) && n.tagName !== 'IMG' && !isInline(n) && !isChip(n)) // comentario, bloque, <br>

export function blockOf(node: Node): Block | null {
  let child: Node | null = null
  let current: Node | null = node
  while (current && !(isElement(current) && BLOCKS.has(current.tagName))) {
    child = current
    current = current.parentNode
  }
  if (!isElement(current)) return null
  if (current.tagName !== 'BODY' && !hasBlockChild(current)) return { el: current }
  if (!child || breaksRun(child)) return null
  const run = [child]
  while (run[0]!.previousSibling && !breaksRun(run[0]!.previousSibling)) run.unshift(run[0]!.previousSibling)
  while (run.at(-1)!.nextSibling && !breaksRun(run.at(-1)!.nextSibling!)) run.push(run.at(-1)!.nextSibling!)
  return run.some((n) => !isBlank(n)) ? { run } : null
}

function leavesOfBlock(block: Block): Node[] {
  const leaves: Node[] = []
  ;(block.el ? [block.el] : block.run).forEach((node) => walkLeaves(node, (leaf) => leaves.push(leaf)))
  return leaves
}

/** Nodo donde está el cursor. */
export function cursorNode(range: Range): Node {
  const { startContainer: node, startOffset: offset } = range
  const chip = chipOf(node)
  if (chip) return chip
  if (!isElement(node)) return node
  // Cursor "entre hijos": el anterior (se sigue escribiendo con su formato) o el siguiente.
  const near = node.childNodes[offset - 1] ?? node.childNodes[offset]
  if (!near || near.nodeType === 8 || (isElement(near) && near.tagName === 'BR')) return node
  return near
}

/** Bloques que toca la selección (o el del cursor), sin repetir. */
function blocksIn(doc: Document, range: Range): Block[] {
  const leaves = leavesIn(doc, range)
  const nodes = leaves.length ? leaves : [cursorNode(range)]
  const seen = new Set<Node>()
  const blocks: Block[] = []
  for (const node of nodes) {
    const block = blockOf(node)
    const key = block && (block.el ?? block.run[0]!)
    if (!key || seen.has(key)) continue
    seen.add(key)
    blocks.push(block!)
  }
  return blocks
}

/** Recuerda la selección antes de mover nodos (moverlos la descoloca) y la repone. */
export function keepRange(doc: Document, range: Range) {
  const { startContainer, startOffset, endContainer, endOffset } = range
  const replaced = new Map<Node, Node>()
  return {
    replaced,
    restore() {
      const next = doc.createRange()
      const point = (node: Node, offset: number) => {
        const target = replaced.get(node) ?? node
        const length = isText(target) ? target.length : target.childNodes.length
        return [target, Math.min(offset, length)] as const
      }
      next.setStart(...point(startContainer, startOffset))
      next.setEnd(...point(endContainer, endOffset))
      return next
    },
  }
}

function retag(el: Element, tag: string, replaced: Map<Node, Node>) {
  const next = el.ownerDocument.createElement(tag)
  // ❌ setAttribute(name, value) valida el nombre y lanza con nombres raros; copiar el atributo no.
  for (const attr of el.attributes) next.setAttributeNode(attr.cloneNode() as Attr)
  next.append(...el.childNodes)
  el.replaceWith(next)
  replaced.set(el, next)
  return next
}

// ---------- Operaciones (devuelven la selección nueva; null = no se cambió nada) ----------

/** Fuente, tamaño o color: en la selección; sin selección, en el bloque del cursor. */
export function applyInline(doc: Document, range: Range, prop: InlineProp, value: string): Range | null {
  if (!range.collapsed) {
    const leaves = splitLeaves(doc, range)
    if (!leaves.length) return null
    styleLeaves(doc, leaves, prop, value)
    itemsOf(leaves).forEach(syncMarker)
    return rangeAround(doc, leaves)
  }
  // Sin selección: todo el texto del bloque, en <span>. ❌ En el style del bloque: "Quitar
  // formato" no podría distinguirlo de los estilos propios de la plantilla (celda, pie...).
  const [block] = blocksIn(doc, range)
  if (!block || block.el?.matches('[data-page-break]')) return null
  const keep = keepRange(doc, range)
  const leaves = leavesOfBlock(block)
  if (leaves.length) {
    styleLeaves(doc, leaves, prop, value)
    itemsOf(leaves).forEach(syncMarker)
  } else if (block.el) setStyle(block.el, prop, value) // bloque vacío: para lo que se escriba
  return keep.restore()
}

/** Interlineado o alineación: son del bloque. */
export function applyBlockStyle(doc: Document, range: Range, prop: BlockProp, value: string): Range | null {
  const blocks = blocksIn(doc, range)
  if (!blocks.length) return null
  const keep = keepRange(doc, range)
  for (const block of blocks) {
    const el = block.el ?? wrap(doc, block.run, 'div') // texto suelto: necesita su propia caja
    stripDescendants(el, [prop])
    setStyle(el, prop, value)
    if (prop === 'text-align' && el.tagName === 'LI') alignMarker(el)
  }
  return keep.restore()
}

/** Párrafo / Título 1-3. */
export function setBlockTag(doc: Document, range: Range, tag: BlockTag): Range | null {
  const blocks = blocksIn(doc, range)
  const keep = keepRange(doc, range)
  let changed = false
  for (const block of blocks) {
    if (!block.el) wrap(doc, block.run, tag)
    else if (/^(P|H[1-6])$/.test(block.el.tagName)) {
      const el = block.el
      const parent = el.parentElement!
      // Título creado dentro de una celda o viñeta: "Párrafo" lo deshace sin dejar un <p>.
      const unwrapCell = tag === 'p' && /^(TD|TH|LI)$/.test(parent.tagName) && el.tagName !== 'P' && !el.attributes.length
      if (el.tagName === tag.toUpperCase()) continue
      if (unwrapCell && [...parent.childNodes].every((n) => n === el || isBlank(n))) unwrap(el)
      else retag(el, tag, keep.replaced)
    } else {
      // Celda, viñeta, caja...: no se cambia la etiqueta; se envuelve su contenido.
      if (tag === 'p' || block.el.matches('[data-page-break]') || !block.el.textContent?.trim()) continue
      const inner = wrap(doc, [...block.el.childNodes], tag)
      keep.replaced.set(block.el, inner)
    }
    changed = true
  }
  return changed ? keep.restore() : null
}

const listItemOf = (block: Block) => (block.el ?? block.run[0]!.parentElement)?.closest('li') ?? null

const isBlockElement = (n: Node) => isElement(n) && (BLOCKS.has(n.tagName) || STRUCTURES.has(n.tagName) || n.tagName === 'HR')
// Comentarios hb:, etiquetas de bloque y espacios: no son contenido de un párrafo.
const isFiller = (n: Node) => n.nodeType === 8 || isBlank(n) || (isElement(n) && n.hasAttribute('data-design-ui'))

/**
 * Lo que queda al sacar un <li> de su lista, ya como HTML válido.
 * ❌ Renombrar <li> a <p>: con <li><p>..</p></li> o una sublista salía <p><p> / <p><ul>, que al
 *    recargar el parser deshacía en párrafos vacíos.
 * ✅ Los bloques salen tal cual; solo el texto suelto se mete en un <p>.
 */
function unlistItem(li: Element, replaced: Map<Node, Node>): Node[] {
  const doc = li.ownerDocument
  const out: Node[] = []
  let loose: Node[] = []
  const flush = () => {
    const first = loose.findIndex((n) => !isFiller(n))
    if (first === -1) out.push(...loose)
    else {
      const end = loose.findLastIndex((n) => !isFiller(n)) + 1
      const paragraph = doc.createElement('p')
      paragraph.append(...loose.slice(first, end))
      out.push(...loose.slice(0, first), paragraph, ...loose.slice(end))
    }
    loose = []
  }
  for (const child of [...li.childNodes]) {
    if (!isBlockElement(child)) loose.push(child)
    else {
      flush()
      out.push(child)
    }
  }
  flush()
  if (!out.some(isElement)) out.push(doc.createElement('p').appendChild(doc.createElement('br')).parentElement!) // viñeta vacía

  // Los atributos de la viñeta (class, style, id) pasan al primer elemento que sale.
  const first = out.find((n): n is HTMLElement => isElement(n) && !n.hasAttribute('data-design-ui'))!
  for (const attr of li.attributes) {
    if (attr.name === 'value') continue
    if (!first.hasAttribute(attr.name)) first.setAttributeNode(attr.cloneNode() as Attr)
    else if (attr.name === 'style') first.setAttribute('style', `${attr.value}; ${first.getAttribute('style')}`)
    else if (attr.name === 'class') first.setAttribute('class', `${attr.value} ${first.getAttribute('class')}`)
  }
  setStyle(first, 'list-style-position', null) // ya no hay número que mover
  replaced.set(li, first)
  return out
}

/** Número que le toca a la viñeta siguiente a `items` en una lista numerada. */
function numberAfter(list: Element, items: Element[], total: number): number {
  const step = list.hasAttribute('reversed') ? -1 : 1
  let next = Number(list.getAttribute('start') ?? (step === 1 ? 1 : total))
  for (const li of items) next = Number(li.getAttribute('value') ?? next) + step
  return next
}

/** Viñetas / numeración: poner, cambiar de tipo o quitar. */
export function toggleList(doc: Document, range: Range, tag: ListTag): Range | null {
  const blocks = blocksIn(doc, range)
  if (!blocks.length) return null
  const keep = keepRange(doc, range)
  const items = blocks.map(listItemOf)

  if (items.every((li) => li !== null)) {
    const list = items[0]!.parentElement!
    if (!items.every((li) => li.parentElement === list) || !/^(UL|OL)$/.test(list.tagName)) return null
    if (list.tagName !== tag.toUpperCase()) {
      retag(list, tag, keep.replaced)
      return keep.restore()
    }
    // ❌ Partir una lista con {{#each}} separaría la apertura de su cierre.
    if ([...list.childNodes].some((n) => n.nodeType === 8)) return null
    if (/^(UL|OL)$/.test(list.parentElement!.tagName)) return null // un <p> no cabe ahí
    const selected = new Set(items)
    const all = [...list.children]
    const from = all.indexOf(items[0]!)
    const to = all.indexOf(items.at(-1)!) + 1
    const rest = all.slice(to)
    const next = list.tagName === 'OL' ? numberAfter(list, all.slice(0, from), all.length) : 0
    let after: ChildNode = list
    for (const li of all.slice(from, to)) {
      if (!selected.has(li as HTMLLIElement)) continue
      const nodes = unlistItem(li, keep.replaced)
      // La sangría de la lista se la lleva el párrafo que sale.
      const paragraph = nodes.find((n): n is HTMLElement => isElement(n) && !n.hasAttribute('data-design-ui'))
      if (paragraph && list.hasAttribute('data-sangria') && !paragraph.hasAttribute('data-sangria'))
        moveIndent(list.cloneNode(false) as Element, paragraph)
      after.after(...nodes)
      after = nodes.at(-1) as ChildNode
      li.remove()
    }
    if (rest.length) {
      const tail = list.cloneNode(false) as Element
      tail.append(...rest)
      after.after(tail)
      if (from > 0) tail.removeAttribute('id') // el id se queda en la primera parte
      if (list.tagName === 'OL') tail.setAttribute('start', String(next)) // sigue la cuenta
    }
    if (!list.querySelector('li')) list.remove()
    return keep.restore()
  }
  if (items.some((li) => li !== null)) return null

  const elements = blocks.map((b) => b.el)
  if (elements.every((el) => el?.tagName === 'P')) {
    const paragraphs = elements as HTMLElement[]
    // Solo párrafos SEGUIDOS: entre medias no puede haber tablas, comentarios hb: ni otra celda.
    for (let i = 1; i < paragraphs.length; i++) {
      let node = paragraphs[i - 1]!.nextSibling
      while (node && isBlank(node)) node = node.nextSibling
      if (node !== paragraphs[i]) return null
    }
    const list = doc.createElement(tag)
    paragraphs[0]!.before(list)
    paragraphs.forEach((p) => list.append(retag(p, 'li', keep.replaced)))
    // Texto que ya traía tamaño o alineación antes de ser lista.
    ;[...list.children].forEach((item) => {
      syncMarker(item)
      alignMarker(item)
    })
    liftIndent(list)
    return keep.restore()
  }

  // Un solo bloque que no es párrafo (celda, caja, texto suelto): la lista va DENTRO.
  if (blocks.length !== 1) return null
  const [block] = blocks
  if (block!.el && !/^(TD|TH|DIV)$/.test(block!.el.tagName)) return null
  if (block!.el?.matches('[data-page-break]')) return null
  const list = doc.createElement(tag)
  const li = list.appendChild(doc.createElement('li'))
  const content = block!.el ? [...block!.el.childNodes] : block!.run
  if (block!.el) block!.el.append(list)
  else content[0]!.parentNode!.insertBefore(list, content[0]!)
  li.append(...content)
  syncMarker(li)
  if (block!.el) keep.replaced.set(block!.el, li)
  return keep.restore()
}

// ---------- Quitar formato ----------

const CLEAR_TAGS = new Set('B STRONG I EM U S STRIKE FONT'.split(' '))
const CLEAR_PROPS = ['font', 'font-size', 'font-family', 'font-weight', 'font-style', 'color', 'background-color', 'text-decoration', 'line-height']

function clearElement(el: Element) {
  if (CLEAR_TAGS.has(el.tagName)) return unwrap(el)
  CLEAR_PROPS.forEach((p) => setStyle(el, p, null))
  if (isBareSpan(el)) unwrap(el)
}

function clearInside(el: Element) {
  // De dentro hacia fuera: al desenvolver un padre, los hijos ya están limpios.
  ;[...el.querySelectorAll('*')].reverse().forEach((child) => {
    if (!child.matches('[data-design-ui], span[data-hb]') && INLINE.has(child.tagName)) clearElement(child)
  })
}

/** Deja `run` solo dentro de `parent`: lo de antes y lo de después pasa a copias de `parent`. */
function isolate(parent: Element, run: Node[]) {
  const nodes = [...parent.childNodes]
  const copy = (part: Node[]) => {
    if (!part.some((n) => !isText(n) || n.data)) return null
    const clone = parent.cloneNode(false) as Element
    clone.append(...part)
    return clone
  }
  const before = copy(nodes.slice(0, nodes.indexOf(run[0] as ChildNode)))
  const after = copy(nodes.slice(nodes.indexOf(run.at(-1) as ChildNode) + 1))
  if (before) parent.before(before)
  if (after) parent.after(after)
  return { before, after }
}

/** Parte `parent` alrededor de `run` y limpia el trozo del medio. El id queda en la primera parte. */
function clearAround(parent: Element, run: Node[]): Node[] {
  const { before, after } = isolate(parent, run)
  const inner = [...parent.childNodes]
  const id = parent.getAttribute('id')
  if (before) parent.removeAttribute('id')
  clearElement(parent)
  // ❌ cloneNode copia el id: quedaban dos elementos con el mismo.
  if (before || parent.isConnected) after?.removeAttribute('id')
  else if (id !== null) after?.setAttribute('id', id)
  return parent.isConnected ? [parent] : inner
}

// Solo el formato del CONTENIDO (etiquetas en línea). Los style de celdas, encabezado, pie y
// demás bloques son diseño de la plantilla: no se tocan.
export function clearFormat(doc: Document, range: Range): Range | null {
  let leaves: Node[]
  let keep: ReturnType<typeof keepRange> | null = null
  if (range.collapsed) {
    const [block] = blocksIn(doc, range)
    if (!block) return null
    keep = keepRange(doc, range)
    leaves = leavesOfBlock(block)
  } else leaves = splitLeaves(doc, range)
  if (!leaves.length) return null

  // Viñetas seleccionadas enteras: se les quita lo que syncMarker les copió.
  const selected = new Set(leaves)
  for (const li of itemsOf(leaves)) {
    const own = ownLeaves(li)
    if (own.every((leaf) => selected.has(leaf))) MARKER_PROPS.forEach((p) => setStyle(li, p, null))
  }

  for (const run of runsOf(leaves)) {
    run.forEach((node) => {
      if (isInline(node)) clearInside(node)
    })
    let nodes = run
    // Subir por los elementos en línea que envuelven al tramo, partiéndolos. Los enlaces no.
    let parent = nodes[0]!.parentNode
    while (isInline(parent) && parent.tagName !== 'A') {
      const next: ParentNode | null = parent.parentNode
      nodes = clearAround(parent, nodes)
      parent = next
    }
    nodes.forEach((node) => {
      if (isInline(node) && node.isConnected) clearElement(node)
    })
  }
  return keep ? keep.restore() : rangeAround(doc, leaves)
}

// ---------- Estado de la barra ----------

const same = <T>(values: T[]): T | undefined => (values.every((v) => v === values[0]) ? values[0] : undefined)

export const toPt = (px: string) => Math.round(parseFloat(px) * 0.75 * 10) / 10

function toHex(color: string) {
  const [r = 0, g = 0, b = 0] = (color.match(/\d+(\.\d+)?/g) ?? []).map(Number)
  return `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`
}

function fontName(family: string) {
  const first = family.split(',')[0]!.replace(/["']/g, '').trim()
  return FONTS.find((f) => f.match.includes(first.toLowerCase()))?.name ?? first
}

function lineHeightOf(el: Element) {
  const style = computed(el)
  const ratio = parseFloat(style.lineHeight) / parseFloat(style.fontSize)
  return Number.isFinite(ratio) ? String(Math.round(ratio * 100) / 100) : ''
}

export function readFormat(doc: Document, range: Range): FormatState {
  const leaves = leavesIn(doc, range)
  const nodes = leaves.length ? leaves : [cursorNode(range)]
  // Elementos que dan el estilo a cada hoja. Tope: "seleccionar todo" en 100 KB.
  const holders = [...new Set(nodes.map((n) => (isText(n) || isChip(n) ? n.parentElement! : (n as Element))))].slice(0, 200)
  if (!holders.length) return EMPTY_FORMAT
  const styles = holders.map(computed)
  const blocks = blocksIn(doc, range).slice(0, 200)
  const boxes = blocks.map((b) => b.el ?? b.run[0]!.parentElement!)

  const tags = blocks.map((b) => {
    const tag = b.el?.tagName.toLowerCase()
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') return tag
    return tag && /^h\d$/.test(tag) ? '' : 'p'
  })
  const align = same(boxes.map((el) => computed(el).textAlign.replace('start', 'left').replace('-webkit-', ''))) ?? ''

  return {
    bold: doc.queryCommandState('bold'),
    italic: doc.queryCommandState('italic'),
    underline: doc.queryCommandState('underline'),
    block: same(tags) ?? '',
    font: same(styles.map((s) => fontName(s.fontFamily))) ?? '',
    size: same(styles.map((s) => toPt(s.fontSize))) ?? null,
    color: same(styles.map((s) => toHex(s.color))) ?? '#000000',
    lineHeight: same(boxes.map(lineHeightOf)) ?? '',
    align,
    list: same(boxes.map((el) => (el.closest('li')?.parentElement?.tagName.toLowerCase() ?? '') as ListTag | '')) ?? '',
  }
}

/** Tamaño (pt) del primer texto: base de − / + cuando hay varios distintos. */
export function firstSize(doc: Document, range: Range): number {
  const node = leavesIn(doc, range)[0] ?? cursorNode(range)
  const el = isText(node) || isChip(node) ? node.parentElement! : (node as Element)
  return toPt(computed(el).fontSize)
}
