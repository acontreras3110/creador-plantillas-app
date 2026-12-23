// Detecta el tipo REAL de una imagen mirando sus primeros bytes («magic bytes»), no su nombre ni
// el `file.type` del navegador (que sale de la extensión y se falsifica renombrando el archivo).
// Funciones puras, sin React ni DOM: se pueden probar con cualquier runtime de JS.

export type SniffedImage = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'image/svg+xml'

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((b, i) => bytes[offset + i] === b)

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))

/** ¿Empieza por `<svg` tras espacios, BOM, prólogo XML, comentarios y DOCTYPE? */
function looksLikeSvg(bytes: Uint8Array): boolean {
  let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '')
  for (;;) {
    text = text.trimStart()
    const skip = [
      ['<?', '?>'],
      ['<!--', '-->'],
      ['<!', '>'], // DOCTYPE
    ].find(([open]) => text.startsWith(open))
    if (!skip) break
    const end = text.indexOf(skip[1], skip[0].length)
    if (end === -1) return false
    text = text.slice(end + skip[1].length)
  }
  return /^<svg[\s>/]/.test(text)
}

/** Solo los formatos de mapa de bits (los que tienen firma binaria). */
function sniffRaster(bytes: Uint8Array): SniffedImage | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) return 'image/gif'
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp'
  return null
}

/** MIME real según los bytes, o null si no es PNG/JPEG/GIF/WebP/SVG. */
export function sniffImage(bytes: Uint8Array): SniffedImage | null {
  return sniffRaster(bytes) ?? (looksLikeSvg(bytes) ? 'image/svg+xml' : null)
}

// Un SVG es XML con superpoderes: puede llevar scripts, formularios HTML y referencias externas.
// 🔑 Las reglas son LAS MISMAS que las de la API (`api/src/lib/imageData.ts`, función `svgProblem`):
// ❌ Aquí algo más laxo -> el archivo se acepta al elegirlo y la API lo borra al guardar.
// ❌ Aquí más estricto -> se rechaza un SVG que la API sí guardaría.
// ✅ Misma política; si cambia la de la API, se cambia aquí también.
//  - sí: `<image href="data:image/(png|jpeg|gif|webp);base64,...">` con magic bytes válidos, refs `#id`,
//    `url(#id)` (con comillas o `&quot;`) y entidades nombradas/numéricas;
//  - no: script/foreignObject/iframe/..., on*, javascript:/vbscript:/data:text/html, href/src que no
//    empiece por «#», `url(` que no empiece por «#», @import, <?xml-stylesheet, <!ENTITY y DOCTYPE con `[`.

const NAMED_ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'" }
const safeChar = (n: number) => (n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')

/**
 * Decodifica entidades que se usan para esconder palabras («&#x6a;avascript:») y las nombradas
 * comunes de un SVG legítimo (`style="fill:url(&quot;#g&quot;)"`). Hasta 3 pasadas: también ve las
 * doblemente codificadas (más estricto que un navegador, igual que la API).
 */
function decodeObviousEntities(s: string): string {
  let cur = s
  for (let i = 0; i < 3; i++) {
    const next = cur
      .replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => safeChar(parseInt(h, 16)))
      .replace(/&#(\d+);?/g, (_, d: string) => safeChar(parseInt(d, 10)))
      .replace(/&(quot|amp|lt|gt|apos);/gi, (_, n: string) => NAMED_ENTITIES[n.toLowerCase()] ?? '')
      .replace(/&colon;/gi, ':')
      .replace(/&tab;|&newline;/gi, '')
    if (next === cur) break
    cur = next
  }
  return cur
}

/** Quita lo que el navegador ignora en una URL. Recorte a mano: una regex con `$` sobre espacios es cuadrática. */
function normalizeUrl(v: string): string {
  const clean = v.replace(/[\t\n\r]/g, '')
  let start = 0
  let end = clean.length
  while (start < end && clean.charCodeAt(start) <= 0x20) start++
  while (end > start && clean.charCodeAt(end - 1) <= 0x20) end--
  return clean.slice(start, end)
}

const isDataUri = (v: string) => /^data:/i.test(normalizeUrl(v))

/** Bytes de un payload sin base64: %XX -> byte, el resto UTF-8. */
function percentDecode(s: string): Uint8Array {
  const out: number[] = []
  const encoder = new TextEncoder()
  for (let i = 0; i < s.length; ) {
    if (s[i] === '%' && /^[0-9a-f]{2}$/i.test(s.slice(i + 1, i + 3))) {
      out.push(parseInt(s.slice(i + 1, i + 3), 16))
      i += 3
    } else {
      const ch = String.fromCodePoint(s.codePointAt(i)!)
      for (const b of encoder.encode(ch)) out.push(b)
      i += ch.length
    }
  }
  return Uint8Array.from(out)
}

const RASTER_MIME: Record<string, SniffedImage> = {
  'image/png': 'image/png',
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/gif': 'image/gif',
  'image/webp': 'image/webp',
}

/** `data:` raster (PNG/JPEG/GIF/WebP) cuyo contenido REAL coincide con el MIME declarado. */
function isValidRasterDataUri(value: string): boolean {
  const m = /^data:([^,]*),([\s\S]*)$/i.exec(normalizeUrl(value))
  if (!m) return false
  const [mime = '', ...params] = m[1]!.split(';').map((p) => p.trim().toLowerCase())
  const declared = RASTER_MIME[mime]
  if (!declared) return false
  const payload = m[2]!
  let bytes: Uint8Array
  if (params.includes('base64')) {
    let b64 = payload
    if (b64.includes('%')) {
      try {
        b64 = decodeURIComponent(b64)
      } catch {
        return false
      }
    }
    b64 = b64.replace(/\s+/g, '')
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) return false
    try {
      bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    } catch {
      return false
    }
  } else {
    bytes = percentDecode(payload)
  }
  return bytes.length > 0 && sniffRaster(bytes) === declared
}

// href/src (con o sin xlink:) de un SVG. Sin cuantificadores anidados: lineal.
const SVG_URL_ATTR = /(^|[\s"'/])((?:xlink:)?(?:href|src)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi
// Única `data:` que admite un SVG, y solo en href/src: imagen RASTER (nunca otro SVG: sin recursión).
const SVG_RASTER_DATA = /^data:image\/(?:png|jpeg|jpg|gif|webp)[;,]/i

/** ¿Algún `<!doctype ... [` (subconjunto interno) antes de su `>`? Búsqueda lineal con indexOf. */
function hasDoctypeSubset(lower: string): boolean {
  let from = 0
  for (;;) {
    const at = lower.indexOf('<!doctype', from)
    if (at === -1) return false
    const bracket = lower.indexOf('[', at)
    if (bracket === -1) return false
    const gt = lower.indexOf('>', at)
    if (gt === -1 || bracket < gt) return true
    from = gt + 1
  }
}

/** Quita los caracteres de control salvo tab, salto de línea y retorno (sin regex: oxlint no-control-regex). */
const stripControls = (s: string) =>
  [...s].filter((c) => {
    const n = c.charCodeAt(0)
    return n > 0x1f || n === 0x09 || n === 0x0a || n === 0x0d
  }).join('')

/**
 * Motivo (en español, para el usuario) por el que el SVG no se admite, o `null` si es texto inerte.
 * ❌ «Es un .svg, será un dibujo» -> ✅ se rechaza todo lo activo o que salga a la red.
 */
export function svgProblem(raw: string): string | null {
  // Controles (salvo tab/salto) fuera: «<scr\0ipt» no debe esquivar la búsqueda.
  let text = decodeObviousEntities(stripControls(raw.replace(/^\uFEFF/, '')))
  // Imágenes raster válidas dentro del SVG: se sustituyen por «#img» (el Base64 distingue
  // mayúsculas, por eso se valida antes de pasar a minúsculas).
  text = text.replace(SVG_URL_ATTR, (whole, pre: string, name: string, a?: string, b?: string, c?: string) => {
    const v = (a ?? b ?? c ?? '').trim()
    return isDataUri(v) && SVG_RASTER_DATA.test(normalizeUrl(v)) && isValidRasterDataUri(v) ? `${pre}${name}"#img"` : whole
  })
  const lower = text.toLowerCase()
  const compact = lower.replace(/\s+/g, '')
  if (!/<\s*svg[\s>/]/.test(lower)) return 'no es un SVG'
  if (/<\s*(script|foreignobject|iframe|object|embed|applet|frame|frameset|meta|link|base)\b/.test(lower))
    return 'contiene un elemento activo (script, foreignObject, iframe, object, embed…)'
  if (/[\s"'/]on[a-z]+\s*=/.test(lower)) return 'contiene eventos (onload, onclick…)'
  if (/javascript:|vbscript:|data:text\/html/.test(compact))
    return 'contiene una URL ejecutable (javascript:, vbscript: o data:text/html)'
  if (/<!entity|<\?xml-stylesheet|@import/.test(lower) || hasDoctypeSubset(lower))
    return 'contiene entidades u hojas de estilo externas (<!ENTITY, <?xml-stylesheet, @import o DOCTYPE con [ ])'
  for (const m of lower.matchAll(/(?:^|[\s"'/])(?:xlink:)?(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    const v = (m[1] ?? m[2] ?? m[3] ?? '').trim()
    if (!v.startsWith('#'))
      return 'tiene un enlace o imagen externa (solo valen referencias «#id» e imágenes PNG/JPEG/GIF/WebP incrustadas)'
  }
  for (const m of lower.matchAll(/url\(\s*["']?\s*([^)"']*)/g)) {
    if (!m[1]!.trim().startsWith('#')) return 'usa url() hacia fuera del SVG (solo vale url(#id))'
  }
  return null
}
