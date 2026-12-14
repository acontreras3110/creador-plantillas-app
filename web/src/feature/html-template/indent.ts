// Sangría de la vista Diseño (botones ⇤ ⇥ y Tab / Shift+Tab): DOM puro, sin React.
//
// - Párrafo, título, caja: margin-left en pasos de 36pt. En una celda, padding-left (el margen no
//   existe en celdas y así la tabla no se mueve).
// - Lista: se anida como sublista (mismo ul/ol) o sube un nivel.
//
// ❌ Solo sumar y restar al margin-left: al disminuir no se sabe qué era de la plantilla.
// ✅ data-sangria = pasos añadidos aquí; data-sangria-base = lo que había escrito antes. Sin
//    data-sangria no se disminuye nada: los estilos propios no se tocan.
import { decodeHbComment, mustacheInner } from './designDoc'
import {
  alignMarker,
  blockOf,
  computed,
  cursorNode,
  isElement,
  isText,
  keepRange,
  leavesIn,
  setStyle,
  styleOf,
  syncMarker,
  toPt,
  unwrap,
  wrap,
  type Block,
} from './textFormat'

export const INDENT_STEP = 36 // pt
const MAX_STEPS = 8 // 288pt: más de media hoja A4
const MIN_WIDTH = 96 // px de texto que deben quedar (en una celda, la mitad)

const isList = (el: Element | null) => el?.tagName === 'UL' || el?.tagName === 'OL'
const isCell = (el: Element) => el.tagName === 'TD' || el.tagName === 'TH'
const stepsOf = (el: Element) => Number(el.getAttribute('data-sangria')) || 0
const propOf = (el: Element) => (isCell(el) ? 'padding-left' : 'margin-left')

// ---------- Un elemento: margin-left / padding-left ----------

/** Cuánto sobresale por la derecha del hueco de su contenedor (px). */
function overflow(el: Element): number {
  const parent = el.parentElement!
  const style = computed(parent)
  const limit = parent.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth)
  return el.getBoundingClientRect().right - limit
}

function textWidth(el: Element): number {
  const style = computed(el)
  return el.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
}

/** Quita lo que añadió la sangría y repone lo que hubiera escrito antes. */
function removeIndent(el: Element) {
  if (!el.hasAttribute('data-sangria')) return
  setStyle(el, propOf(el), el.getAttribute('data-sangria-base'))
  el.removeAttribute('data-sangria')
  el.removeAttribute('data-sangria-base')
}

/** Un paso más o menos. false = no se puede (mínimo, tope o no cabe) y queda como estaba. */
function shift(el: Element, delta: -1 | 1): boolean {
  const current = stepsOf(el)
  const steps = current + delta
  if (steps < 0 || steps > MAX_STEPS) return false
  const prop = propOf(el)
  const attributes = ['style', 'data-sangria', 'data-sangria-base'].map((name) => [name, el.getAttribute(name)] as const)
  const boxes = [el, el.closest('table')].filter((box) => box !== null)
  const before = boxes.map(overflow)
  const offset = computed(el).getPropertyValue(prop)
  // Lo ya estrecho (una celda pequeña) no cuenta: solo se rechaza si la sangría lo estrecha.
  const narrowest = Math.min(textWidth(el), isCell(el) ? MIN_WIDTH / 2 : MIN_WIDTH) - 1

  const original = current ? el.getAttribute('data-sangria-base') : (styleOf(el, prop) ?? null)
  removeIndent(el)
  if (steps === 0) return true
  // Lo que ya tenía (su style, una clase o "margin: ..."): los pasos se suman a eso.
  const base = toPt(computed(el).getPropertyValue(prop))
  setStyle(el, prop, `${Math.round((base + steps * INDENT_STEP) * 10) / 10}pt`)
  el.setAttribute('data-sangria', String(steps))
  if (original !== null) el.setAttribute('data-sangria-base', original)

  const fits =
    delta < 0 ||
    (computed(el).getPropertyValue(prop) !== offset && // un !important que manda: no fingir
      textWidth(el) >= narrowest &&
      boxes.every((box, i) => overflow(box) <= Math.max(before[i]!, 0) + 1))
  if (!fits) {
    for (const [name, value] of attributes) {
      if (value === null) el.removeAttribute(name)
      else el.setAttribute(name, value)
    }
  }
  return fits
}

// ---------- Bloques de texto ----------

// La hoja, el encabezado y el pie no se mueven: se sangra una caja con su contenido.
// Hoja = <div class="page"> o el ÚNICO <div> que envuelve el documento (p. ej. class="hoja").
// ❌ 'body > div' a secas: en un fragmento, la caja recién creada y los <div> propios pasaban por
//    hoja (cada Tab anidaba otra caja y Shift+Tab no quitaba la primera).
function isContainer(el: Element) {
  if (el.matches('body > div.page, [data-pdf-header], [data-pdf-footer]')) return true
  // La caja propia, o un <div> ya sangrado, se siguen moviendo ellos.
  if (!el.matches('body > div:not([data-sangria-caja], [data-sangria])')) return false
  return [...el.parentElement!.childNodes].every(
    (node) =>
      node === el ||
      node.nodeType === 8 || // comentarios
      (isText(node) && !node.data.trim()) ||
      (isElement(node) && node.matches('style, script, title, meta, [data-design-ui], [data-pdf-header], [data-pdf-footer]')),
  )
}

function indentBlock(doc: Document, block: Block, delta: -1 | 1): boolean {
  const el = block.el
  if (el?.matches('[data-page-break]')) return false
  if (el && !isContainer(el)) {
    if (!shift(el, delta)) return false
    // La caja que se creó para sangrar texto suelto, ya sin sangría, sobra.
    if (!stepsOf(el) && el.hasAttribute('data-sangria-caja') && el.attributes.length === 1) unwrap(el)
    return true
  }
  if (delta < 0) return false
  const nodes = el ? [...el.childNodes] : [...block.run!]
  if (!nodes.length) return false
  // El <br> que cierra la línea entra en la caja: fuera, dejaría una línea en blanco de más.
  const next = nodes.at(-1)!.nextSibling
  if (next && isElement(next) && next.tagName === 'BR') nodes.push(next)
  const box = wrap(doc, nodes, 'div')
  box.setAttribute('data-sangria-caja', '')
  if (shift(box, 1)) return true
  unwrap(box)
  return false
}

// ---------- Listas ----------

const hbOf = (node: Node) => {
  const mustache = node.nodeType === 8 ? decodeHbComment(node as Comment) : null
  return mustache === null ? null : mustacheInner(mustache)
}
const opensBlock = (node: Node) => /^(#|\^\s*\S)/.test(hbOf(node) ?? '')
const closesBlock = (node: Node) => (hbOf(node) ?? '').startsWith('/')

/** Algo que cuenta: ni espacios, ni etiquetas de la vista Diseño, ni comentarios normales. */
function isContent(node: Node): boolean {
  if (node.nodeType === 8) return hbOf(node) !== null
  if (isText(node)) return !!node.data.trim()
  return !(isElement(node) && node.hasAttribute('data-design-ui'))
}

/** ¿Cada {{#...}} tiene su {{/...}} dentro del trozo? (un {{else}} suelto tampoco vale) */
function isBalanced(nodes: Node[]): boolean {
  let depth = 0
  for (const node of nodes) {
    if (opensBlock(node)) depth++
    else if (closesBlock(node)) depth--
    else if (depth === 0 && /^(else\b|\^)/.test(hbOf(node) ?? '')) return false
    if (depth < 0) return false
  }
  return depth === 0
}

/**
 * Trozo de la lista que se mueve junto: las viñetas elegidas y los {{#each}}/{{#if}} que las
 * envuelven justo. null = moverlo partiría un bloque.
 */
function unitOf(list: Element, items: Element[]) {
  const nodes = [...list.childNodes]
  let from = nodes.indexOf(items[0]!)
  let to = nodes.indexOf(items.at(-1)!)
  const previous = () => nodes.findLastIndex((n, i) => i < from && isContent(n))
  const next = () => nodes.findIndex((n, i) => i > to && isContent(n))
  for (let a = previous(), b = next(); a >= 0 && b >= 0 && opensBlock(nodes[a]!) && closesBlock(nodes[b]!); a = previous(), b = next()) {
    from = a
    to = b
  }
  // La etiqueta "↻ Repetir..." viaja con su comentario.
  const label = nodes[from - 1]
  if (label && isElement(label) && label.hasAttribute('data-design-ui')) from--
  const unit = nodes.slice(from, to + 1)
  if (!isBalanced(unit)) return null
  return { unit, before: nodes.slice(0, from), after: nodes.slice(to + 1) }
}

/** Lista vacía como `list`, para una parte que se separa de ella. */
function emptyCopy(list: Element): Element {
  const copy = list.cloneNode(false) as Element
  removeIndent(copy)
  ;['id', 'start', 'data-sangria-caja'].forEach((name) => copy.removeAttribute(name))
  return copy
}

/** La sublista con la que termina la viñeta (si es del mismo tipo), o null. */
function lastSublist(li: Element, tag: string): Element | null {
  const last = [...li.childNodes].findLast(isContent)
  return last && isElement(last) && last.tagName === tag ? last : null
}

const LOOK = ['font-size', 'font-family', 'color'] as const
const lookOf = (li: Element) => LOOK.map((prop) => computed(li).getPropertyValue(prop))

// El <li> padre puede traer tamaño o color (syncMarker): al anidar, la hija los heredaría.
function keepLook(li: Element, before: string[]) {
  LOOK.forEach((prop, i) => {
    if (computed(li).getPropertyValue(prop) === before[i]) return
    setStyle(li, prop, prop === 'font-size' ? `${toPt(before[i]!)}pt` : before[i]!)
  })
}

const listItems = (nodes: Node[]) => nodes.filter((n): n is Element => isElement(n) && n.tagName === 'LI')

function nest(list: Element, items: Element[]): boolean {
  const part = unitOf(list, items)
  if (!part) return false
  // Primera viñeta: no hay de quién colgarla. Se sangra la lista entera (si no es ya una sublista).
  if (!listItems(part.before).length) {
    const parent = list.parentElement!
    return parent.tagName !== 'LI' && !isList(parent) && shift(list, 1)
  }
  // ❌ Saltarse un {{/each}} metería la viñeta dentro de la repetición.
  const target = part.before.findLast(isContent)
  if (!target || !isElement(target) || target.tagName !== 'LI') return false

  const moved = listItems(part.unit)
  const looks = moved.map(lookOf)
  let sublist = lastSublist(target, list.tagName)
  const isNew = !sublist
  if (!sublist) sublist = target.appendChild(emptyCopy(list))
  sublist.append(...part.unit)
  // CSS que anula la sangría de las listas (padding: 0): la sublista no se notaría.
  if (isNew && moved[0]!.getBoundingClientRect().left <= target.getBoundingClientRect().left + 1)
    setStyle(sublist, 'padding-left', `${INDENT_STEP}pt`)
  moved.forEach((li, i) => {
    li.removeAttribute('value') // su número era el de la lista anterior
    removeIndent(li) // desde ahora la sangría la da el nivel: no se suma a la de antes
    keepLook(li, looks[i]!)
  })
  ;[target, ...moved].forEach((li) => {
    syncMarker(li)
    alignMarker(li)
  })
  return true
}

function outdent(list: Element, items: Element[]): boolean {
  const owner = list.parentElement!
  // Primer nivel: solo se puede quitar sangría añadida (a la viñeta o a la lista entera).
  if (owner.tagName !== 'LI' && !isList(owner)) {
    const indented = items.filter(stepsOf)
    if (indented.length) return indented.map((li) => shift(li, -1)).includes(true)
    return stepsOf(list) > 0 && shift(list, -1)
  }
  const part = unitOf(list, items)
  if (!part || !isBalanced(part.before)) return false
  const anchor = owner.tagName === 'LI' ? owner : list
  if (anchor === owner) {
    const nodes = [...owner.childNodes]
    // Algo detrás de la sublista (un {{/if}}, texto): sacar la viñeta cambiaría el sentido.
    if (!isList(owner.parentElement) || nodes.slice(nodes.indexOf(list) + 1).some(isContent)) return false
  }
  const moved = listItems(part.unit)
  const rest = part.after.some(isContent) ? part.after : []
  const last = part.unit.findLast(isContent)
  if (rest.length && !(last && isElement(last) && last.tagName === 'LI')) return false

  anchor.after(...part.unit)
  // Las que iban detrás pasan a colgar de la que sube: el orden en la hoja no cambia.
  if (rest.length) {
    const tail = moved.at(-1)!
    ;(lastSublist(tail, list.tagName) ?? tail.appendChild(emptyCopy(list))).append(...rest)
  }
  if (![...list.childNodes].some(isContent)) list.remove()
  moved.forEach((li) => li.removeAttribute('value'))
  ;[owner, ...moved].forEach((li) => {
    if (li.tagName !== 'LI') return
    syncMarker(li)
    alignMarker(li)
  })
  return true
}

// ---------- Operación ----------

/** Aumenta (1) o disminuye (-1) la sangría. Devuelve la selección; null = no se cambió nada. */
export function changeIndent(doc: Document, range: Range, delta: -1 | 1): Range | null {
  const leaves = leavesIn(doc, range)
  const nodes = leaves.length ? leaves : [cursorNode(range)]
  const items = new Set<Element>()
  const blocks = new Map<Node, Block>()
  for (const node of nodes) {
    const host = (isElement(node) ? node : node.parentElement!).closest('li, td, th')
    if (host?.tagName === 'LI' && isList(host.parentElement)) items.add(host)
    else {
      const block = blockOf(node)
      if (block) blocks.set(block.el ?? block.run[0]!, block)
    }
  }
  const keep = keepRange(doc, range)
  // Una viñeta dentro de otra elegida ya se mueve con ella.
  const lists = new Map<Element, Element[]>()
  for (const li of items) {
    if ([...items].some((other) => other !== li && other.contains(li))) continue
    const list = li.parentElement!
    lists.set(list, [...(lists.get(list) ?? []), li])
  }
  const results = [
    ...[...lists].map(([list, selected]) => (delta > 0 ? nest(list, selected) : outdent(list, selected))),
    ...[...blocks.values()].map((block) => indentBlock(doc, block, delta)),
  ]
  return results.includes(true) ? keep.restore() : null
}
