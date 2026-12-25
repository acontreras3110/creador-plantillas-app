// Hipervínculos de la vista Diseño: DOM puro, sin React.
//
// Un enlace es un <a href="..."> normal. El href puede llevar comodines ({{clave}}): van entre
// comillas en el atributo, así que designDoc.ts los deja tal cual en el ida y vuelta, el análisis
// los detecta como variables y la API los rellena (y vuelve a sanear la salida).
import { protectHandlebars } from './designDoc'
import { isElement, keepRange, leavesIn, runsOf, splitLeaves, unwrap, wrap } from './textFormat'

// ---------- La dirección ----------

// Un comodín simple = una clave válida de variable (o this.campo dentro de una lista).
const MUSTACHE = /\{\{\s*((?:this\.)?[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z][A-Za-z0-9_-]*)*)\s*\}\}/g
// Palabras de Handlebars: {{else}} o {{this}} no son datos que se puedan rellenar.
const RESERVED = new Set('else this if unless each with log lookup ifEquals true false null undefined'.split(' '))
const ALLOWED = new Set(['http', 'https', 'mailto', 'tel'])

export type UrlResult = { url: string; error?: undefined } | { url?: undefined; error: string }

/**
 * ❌ Lista negra (javascript:, data:...): siempre queda alguno fuera (vbscript:, file:...).
 * ✅ Lista blanca de esquemas; lo que no trae esquema se completa (https: o mailto:).
 */
export function normalizeUrl(input: string): UrlResult {
  const value = input.trim()
  if (!value) return { error: 'Escribe una dirección.' }
  // El navegador ignora tabuladores y saltos dentro de "java\tscript:": fuera cualquier control.
  if (/\p{Cc}/u.test(value)) return { error: 'La dirección tiene caracteres no permitidos.' }
  const reserved = [...value.matchAll(MUSTACHE)].some((m) => RESERVED.has(m[1]!))
  const plain = value.replace(MUSTACHE, 'x')
  // {{{x}}} insertaría el dato SIN escapar; bloques, helpers y claves raras tampoco.
  if (reserved || /\{\{\{|\}\}\}/.test(value) || /\{\{|\}\}/.test(plain))
    return { error: 'Solo se admiten comodines simples, como {{clave}} (letras sin acentos, números, _ o -).' }
  if (/\s/.test(plain)) return { error: 'La dirección no puede llevar espacios.' }
  // Comillas y < > se codifican: en el atributo no pueden ir tal cual.
  const safe = value.replace(/["<>`]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(plain)?.[1]?.toLowerCase()
  const hostWithPort = /^(localhost|[^/?#:@]+\.[^/?#:@]+):\d+([/?#]|$)/i.test(plain) // "ejemplo.com:8080"
  if (scheme && !hostWithPort) {
    // "{{web}}:..." -> el esquema lo pondría el dato. (No citar `scheme`: es la "x" de sustitución.)
    if (!value.toLowerCase().startsWith(`${scheme}:`))
      return { error: 'El principio de la dirección (http:, mailto:...) no puede ser un comodín. Usa el comodín solo.' }
    if (!ALLOWED.has(scheme)) return { error: `No se permiten enlaces «${scheme}:». Usa http, https, mailto o tel.` }
    if (!plain.slice(scheme.length + 1).replace(/^\/+/, '')) return { error: 'La dirección está incompleta.' }
    return { url: safe }
  }
  if (value.startsWith('{{')) return { url: safe } // el dato puede traer la dirección entera
  if (value.startsWith('//')) return { url: `https:${safe}` }
  if (/^[^@/:?#]+@[^@/:?#]+\.[^@/:?#]+$/.test(plain)) return { url: `mailto:${safe}` }
  if (!/^(localhost|[^./?#:@]+(\.[^./?#:@]+)+)(:\d+)?([/?#]|$)/i.test(plain))
    return { error: 'No parece una dirección. Ejemplo: ejemplo.com' }
  return { url: `https://${safe}` }
}

// ---------- El documento ----------

const linkOf = (node: Node) => (isElement(node) ? node : node.parentElement)?.closest('a') ?? null

// Dentro de estos no puede ir un <a> suelto: rompería la tabla o la lista.
const STRUCTURE_TAGS = new Set(['TABLE', 'TBODY', 'THEAD', 'TFOOT', 'TR', 'COLGROUP', 'UL', 'OL', 'DL'])

export type LinkContext = {
  links: HTMLAnchorElement[] // los que toca la selección (o el del cursor)
  editable: HTMLAnchorElement | null // toda la selección está dentro de este: se cambia su URL
  blocked: string | null // motivo por el que aquí no se puede crear ni editar
}

export function linkContext(doc: Document, range: Range): LinkContext {
  const leaves = leavesIn(doc, range)
  const nodes = leaves.length ? leaves : [range.startContainer]
  const owners = nodes.map(linkOf)
  const links = [...new Set(owners.filter((a) => a !== null))]
  const editable = links.length === 1 && owners.every((a) => a === links[0]) ? links[0]! : null

  let blocked: string | null = null
  // {{#if}} dentro de la etiqueta que ya pone el href: escribir otro lo duplicaría.
  if (editable && decodeURIComponent(editable.getAttribute('data-hb-attrs') ?? '').includes('href'))
    blocked = 'Este enlace usa Handlebars en la propia etiqueta: edítalo en la vista Código.'
  else if (!editable && !leaves.length) {
    const host = isElement(range.startContainer) ? range.startContainer : range.startContainer.parentElement!
    if (!range.collapsed) blocked = 'Selecciona texto para convertirlo en enlace.'
    else if (STRUCTURE_TAGS.has(host.tagName)) blocked = 'Pon el cursor dentro de un texto o una celda.'
  }
  return { links, editable, blocked }
}

const rangeAround = (doc: Document, first: Node, last: Node) => {
  const range = doc.createRange()
  range.setStartBefore(first)
  range.setEndAfter(last)
  return range
}

/** Encoge la selección para que no empiece ni acabe en espacio. */
function trimSpaces(range: Range) {
  const space = (node: Node, at: number) => node.nodeType === 3 && /\s/.test((node as Text).data[at] ?? '')
  while (!range.collapsed && space(range.endContainer, range.endOffset - 1)) range.setEnd(range.endContainer, range.endOffset - 1)
  while (!range.collapsed && space(range.startContainer, range.startOffset)) range.setStart(range.startContainer, range.startOffset + 1)
}

/**
 * Crea o cambia un enlace. `label` es el texto que se inserta si no hay nada seleccionado.
 * Devuelve la selección nueva; null = no se cambió nada.
 */
export function setLink(doc: Document, range: Range, url: string, label: string): Range | null {
  const { editable, blocked, links } = linkContext(doc, range)
  if (blocked) return null
  if (editable) {
    editable.setAttribute('href', url)
    return range.cloneRange()
  }

  if (range.collapsed) {
    const link = doc.createElement('a')
    link.setAttribute('href', url)
    // Como texto (escapado) y con sus comodines convertidos en chips.
    const holder = doc.createElement('template')
    link.textContent = label
    holder.innerHTML = protectHandlebars(link.innerHTML)
    link.replaceChildren(holder.content)
    const at = range.cloneRange()
    const chip = (isElement(at.startContainer) ? at.startContainer : at.startContainer.parentElement)?.closest('span[data-hb]')
    if (chip) {
      at.setStartAfter(chip)
      at.collapse(true)
    }
    at.insertNode(link)
    at.setStartAfter(link)
    at.collapse(true)
    return at
  }

  // Un enlace tocado a medias se toma entero: así no queda un <a> dentro de otro.
  const whole = range.cloneRange()
  const first = linkOf(whole.startContainer)
  if (first && links.includes(first)) whole.setStartBefore(first)
  const last = linkOf(whole.endContainer)
  if (last && links.includes(last)) whole.setEndAfter(last)

  trimSpaces(whole) // el doble clic se lleva el espacio de detrás: fuera del enlace

  // Un <a> por tramo seguido de texto y chips: nunca cruza celdas, viñetas, párrafos ni bloques
  // {{#each}}, así que la tabla o la lista quedan como estaban.
  const runs = runsOf(splitLeaves(doc, whole))
  if (!runs.length) return null
  const made: Element[] = []
  for (const run of runs) {
    const outer = run[0]!.parentElement!.closest('a')
    if (outer) {
      outer.setAttribute('href', url) // no se pudo tomar entero (p. ej. lleva una imagen)
      made.push(outer)
      continue
    }
    const link = wrap(doc, run, 'a')
    link.setAttribute('href', url)
    link.querySelectorAll('a').forEach(unwrap)
    made.push(link)
  }
  return rangeAround(doc, made[0]!, made.at(-1)!)
}

/** Quita los enlaces que toca la selección; el texto se queda. */
export function removeLink(doc: Document, range: Range): Range | null {
  const { links } = linkContext(doc, range)
  if (!links.length) return null
  const keep = keepRange(doc, range)
  const inside = links.some((a) => a === range.startContainer || a === range.endContainer)
  const children = links.flatMap((a) => [...a.childNodes])
  links.forEach(unwrap)
  return inside && children.length ? rangeAround(doc, children[0]!, children.at(-1)!) : keep.restore()
}

// ---------- Vistas previas ----------

/**
 * ❌ Un clic en un enlace dentro del <iframe> sustituye la vista previa por la web enlazada.
 * ✅ target="_blank" en cada enlace: el sandbox (sin allow-popups) bloquea la ventana y no pasa
 *    nada; no hace falta ejecutar código dentro ni relajar el sandbox.
 * ❌ Reescribir el texto buscando "<a": también está dentro de atributos (title="ver <a href>").
 * ✅ DOMParser: el mismo análisis que hará el iframe (no ejecuta scripts ni carga recursos).
 */
export function inertLinks(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const links = doc.querySelectorAll('a, area')
  if (!links.length) return html // sin enlaces: el HTML tal cual
  links.forEach((link) => link.setAttribute('target', '_blank'))
  const doctype = doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) : ''
  return doctype + doc.documentElement.outerHTML
}
