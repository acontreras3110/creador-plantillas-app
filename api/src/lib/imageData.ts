/**
 * Validación de imágenes `data:` (las imágenes de las plantillas NO son ficheros: viajan
 * dentro del HTML como data URI). Función pura, sin dependencias.
 *
 * ❌ Fiarse del MIME declarado: `data:image/jpeg;base64,<?php ... ?>` dice ser JPEG y no lo es.
 * ✅ Decodificar y comprobar los MAGIC BYTES que corresponden al MIME declarado; si no
 *    coinciden, no es imagen. Un SVG es texto con superpoderes (<script>, on*, href externo),
 *    así que se inspecciona su contenido y se rechaza todo lo activo.
 */

/** Tope por imagen, ya decodificada. */
export const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;

const MIME_ALIASES: Record<string, "png" | "jpeg" | "gif" | "webp" | "svg"> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/jpg": "jpeg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

type Kind = (typeof MIME_ALIASES)[string];

/** Quita lo que el navegador ignora en una URL (controles/espacios en los extremos, tab/salto en medio). */
// Recorte a mano: `/[\u0000-\u0020]+$/` es cuadrático con una tirada larga de espacios seguida de otro carácter.
const normalizeUrl = (v: string) => {
  const clean = v.replace(/[\t\n\r]/g, "");
  let start = 0;
  let end = clean.length;
  while (start < end && clean.charCodeAt(start) <= 0x20) start++;
  while (end > start && clean.charCodeAt(end - 1) <= 0x20) end--;
  return clean.slice(start, end);
};

/** ¿El valor es una URL `data:`? (tolera "  DaTa:" y "da\tta:"). */
export const isDataUri = (value: string) => /^data:/i.test(normalizeUrl(value));

const startsWith = (buf: Buffer, bytes: number[], offset = 0) =>
  buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

function hasMagic(kind: Kind, buf: Buffer): boolean {
  switch (kind) {
    case "png":
      return startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "jpeg":
      return startsWith(buf, [0xff, 0xd8, 0xff]);
    case "gif":
      return startsWith(buf, ascii("GIF87a")) || startsWith(buf, ascii("GIF89a"));
    case "webp":
      return startsWith(buf, ascii("RIFF")) && startsWith(buf, ascii("WEBP"), 8);
    default:
      return false;
  }
}

const NAMED_ENTITIES: Record<string, string> = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'" };

/**
 * Decodifica entidades que usan los atacantes para esconder palabras ("&#x6a;avascript:") y las
 * nombradas comunes (&quot; &amp; &lt; &gt; &apos;) que un SVG legítimo usa, p. ej.
 * `style="fill:url(&quot;#g&quot;)"`. Se repite (máx. 3 veces) para ver también las doblemente
 * codificadas ("&amp;#106;avascript:"): es MÁS estricto que un navegador, que decodifica una vez.
 */
function decodeObviousEntities(s: string): string {
  let cur = s;
  for (let i = 0; i < 3; i++) {
    const next = cur
      .replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => safeChar(parseInt(h, 16)))
      .replace(/&#(\d+);?/g, (_, d: string) => safeChar(parseInt(d, 10)))
      .replace(/&(quot|amp|lt|gt|apos);/gi, (_, n: string) => NAMED_ENTITIES[n.toLowerCase()]!)
      .replace(/&colon;/gi, ":")
      .replace(/&tab;|&newline;/gi, "");
    if (next === cur) break;
    cur = next;
  }
  return cur;
}
const safeChar = (n: number) => (n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");

/** Atributo href/src (con o sin xlink:) de un SVG. Sin cuantificadores anidados: lineal. */
const SVG_URL_ATTR = /(^|[\s"'/])((?:xlink:)?(?:href|src)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
/** Única `data:` que admite un SVG, y solo en href/src: imagen RASTER (nunca otro SVG: sin recursión). */
const SVG_RASTER_DATA = /^data:image\/(?:png|jpeg|jpg|gif|webp)[;,]/i;

/**
 * SVG permitido solo si es texto inerte. Política (estricta a propósito):
 *  - sí: `<image href="data:image/(png|jpeg|gif|webp);base64,...">` con magic bytes válidos, refs `#id`,
 *    `url(#id)` (también con comillas o `&quot;`), entidades nombradas/numéricas decodificadas;
 *  - no: script/foreignObject/iframe/..., on*, javascript:/vbscript:, href/src que no empiece por "#"
 *    (ni data: de SVG o de otro tipo), `url(` que no empiece por "#", @import, <?xml-stylesheet,
 *    <!ENTITY y CUALQUIER DOCTYPE con subconjunto interno `[ ... ]` (XXE/"billion laughs").
 * Todas las búsquedas son lineales (sin regex con cuantificadores solapados): entrada hostil = ReDoS.
 */
function svgProblem(raw: Buffer): string | null {
  // Controles (salvo tab/salto) fuera: "<scr\0ipt" no debe esquivar la búsqueda.
  let text = decodeObviousEntities(raw.toString("utf8").replace(/^\uFEFF/, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""));
  // Imágenes raster válidas dentro del SVG: se sustituyen por "#img" (se valida sobre el texto con su
  // mayúsculas/minúsculas: el Base64 las distingue) y no estorban a las búsquedas de abajo.
  text = text.replace(SVG_URL_ATTR, (whole, pre: string, name: string, a?: string, b?: string, c?: string) => {
    const v = (a ?? b ?? c ?? "").trim();
    if (isDataUri(v) && SVG_RASTER_DATA.test(normalizeUrl(v)) && checkImageDataUri(v).ok) return `${pre}${name}"#img"`;
    return whole;
  });
  const lower = text.toLowerCase();
  const compact = lower.replace(/\s+/g, "");
  if (!/<\s*svg[\s>/]/.test(lower)) return "no es un SVG";
  if (/<\s*(script|foreignobject|iframe|object|embed|applet|frame|frameset|meta|link|base)\b/.test(lower)) return "elemento activo";
  if (/[\s"'/]on[a-z]+\s*=/.test(lower)) return "atributo on*";
  if (/javascript:|vbscript:|data:text\/html/.test(compact)) return "URL ejecutable";
  if (/<!entity|<\?xml-stylesheet|@import/.test(lower) || hasDoctypeSubset(lower)) return "entidad/hoja externa";
  for (const m of lower.matchAll(/(?:^|[\s"'/])(?:xlink:)?(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    const v = (m[1] ?? m[2] ?? m[3] ?? "").trim();
    if (!v.startsWith("#")) return "referencia externa";
  }
  for (const m of lower.matchAll(/url\(\s*["']?\s*([^)"']*)/g)) {
    if (!m[1]!.trim().startsWith("#")) return "url() externa";
  }
  return null;
}

/** ¿Algún `<!doctype ... [` (subconjunto interno) antes de su `>`? Búsqueda lineal con indexOf. */
function hasDoctypeSubset(lower: string): boolean {
  let from = 0;
  for (;;) {
    const at = lower.indexOf("<!doctype", from);
    if (at === -1) return false;
    const bracket = lower.indexOf("[", at);
    if (bracket === -1) return false; // ningún "[" más adelante: ningún doctype puede tenerlo
    const gt = lower.indexOf(">", at);
    if (gt === -1 || bracket < gt) return true;
    from = gt + 1;
  }
}

/** Bytes de un payload sin base64: %XX -> byte, el resto UTF-8. */
function percentDecode(s: string): Buffer {
  const parts: Buffer[] = [];
  for (let i = 0; i < s.length; ) {
    if (s[i] === "%" && /^[0-9a-f]{2}$/i.test(s.slice(i + 1, i + 3))) {
      parts.push(Buffer.from([parseInt(s.slice(i + 1, i + 3), 16)]));
      i += 3;
    } else {
      const cp = s.codePointAt(i)!;
      const ch = String.fromCodePoint(cp);
      parts.push(Buffer.from(ch, "utf8"));
      i += ch.length;
    }
  }
  return Buffer.concat(parts);
}

export type ImageCheck = { ok: true } | { ok: false; reason: string; tooLarge?: true };

/** ¿Es `value` (una URL data:) una imagen legítima? */
export function checkImageDataUri(value: string): ImageCheck {
  const url = normalizeUrl(value);
  const m = /^data:([^,]*),([\s\S]*)$/i.exec(url);
  if (!m) return { ok: false, reason: "data URI mal formado" };
  const [mime = "", ...params] = m[1]!.split(";").map((p) => p.trim().toLowerCase());
  const kind = MIME_ALIASES[mime];
  if (!kind) return { ok: false, reason: `MIME no permitido: ${mime || "(vacío)"}` };
  const isBase64 = params.includes("base64");
  const payload = m[2]!;

  // Tope antes de decodificar: no se reserva memoria para algo que ya se sabe demasiado grande.
  if (payload.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) * (isBase64 ? 1 : 3) + 8) return { ok: false, reason: "imagen demasiado grande", tooLarge: true };

  let bytes: Buffer;
  if (isBase64) {
    let b64 = payload;
    if (b64.includes("%")) {
      try {
        b64 = decodeURIComponent(b64);
      } catch {
        return { ok: false, reason: "base64 inválido" };
      }
    }
    b64 = b64.replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) return { ok: false, reason: "base64 inválido" };
    bytes = Buffer.from(b64, "base64");
  } else {
    bytes = percentDecode(payload);
  }
  if (bytes.length === 0) return { ok: false, reason: "imagen vacía" };
  if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, reason: "imagen demasiado grande", tooLarge: true };

  if (kind === "svg") {
    const problem = svgProblem(bytes);
    return problem ? { ok: false, reason: `SVG no permitido: ${problem}` } : { ok: true };
  }
  return hasMagic(kind, bytes) ? { ok: true } : { ok: false, reason: `el contenido no es ${mime}` };
}

export const isValidImageDataUri = (value: string) => checkImageDataUri(value).ok;

/** Atributos que cargan una URL (cualquier elemento). */
export const URL_ATTRIBUTES = new Set(["src", "srcset", "poster", "href", "xlink:href"]);

/** Los comodines de Handlebars ({{firma}}) no se pueden validar al guardar: se revalida tras renderizar. */
const hasPlaceholder = (v: string) => v.includes("{{");

/**
 * Problema de un `data:` en un atributo: "invalid" (no es imagen válida) o "too_large" (imagen auténtica
 * pero por encima de MAX_IMAGE_BYTES). Un valor con `{{...}}` no se valida aquí (render.ts re-sanea la salida).
 * `srcset` lleva varios candidatos ("a.png 1x, data:... 2x").
 */
export function dataUrlProblem(name: string, value: string): "invalid" | "too_large" | null {
  if (!URL_ATTRIBUTES.has(name)) return null;
  const candidates = name === "srcset" ? value.split(/\s+/).map((t) => t.replace(/,+$/, "")) : [value];
  let found: "invalid" | "too_large" | null = null;
  for (const c of candidates) {
    if (!isDataUri(c) || hasPlaceholder(c)) continue;
    const r = checkImageDataUri(c);
    if (r.ok) continue;
    if (!r.tooLarge) return "invalid";
    found = "too_large";
  }
  return found;
}

/** ¿Algún `data:` del atributo es inválido (o demasiado grande)? */
export const hasInvalidDataUrl = (name: string, value: string) => dataUrlProblem(name, value) !== null;

/** `data:` de FUENTE (MIME font/*, application/font-*, application/x-font-*, vnd.ms-fontobject). Solo en url() de CSS. */
const FONT_MIME = /^(?:font\/[a-z0-9.+-]+|application\/(?:font-[a-z0-9.+-]+|x-font-[a-z0-9.+-]+|vnd\.ms-fontobject))$/;
const MAX_FONT_PAYLOAD = 4 * 1024 * 1024;

function isFontDataUri(value: string): boolean {
  const m = /^data:([^,;]*)(?:;[^,]*)?,/i.exec(normalizeUrl(value));
  return !!m && FONT_MIME.test(m[1]!.trim().toLowerCase()) && value.length <= MAX_FONT_PAYLOAD;
}

/** Posición del siguiente `ch` desde `from` con caché: miles de "url(" sin cierre no reescanean (lineal). */
function makeFinder(text: string) {
  const cache = new Map<string, number>();
  return (ch: string, from: number) => {
    const known = cache.get(ch);
    if (known === -1 || (known !== undefined && known >= from)) return known!;
    const at = text.indexOf(ch, from);
    cache.set(ch, at);
    return at;
  };
}

/**
 * Neutraliza SOLO los `url(data:...)` (y `@import "data:..."`) inválidos de un trozo de CSS:
 * quedan como `url()`. Lo demás del CSS no se toca. Conserva imágenes válidas y fuentes `data:`
 * (@font-face). Con `{{...}}` dentro no se valida (se revalida tras renderizar).
 * Devuelve cuántos quitó y cuántos eran imágenes auténticas demasiado grandes (`oversized`).
 * Escáner lineal (no regex): `url(` + miles de espacios sin `)` era cúbico.
 */
export function neutralizeCssDataUrls(css: string): { css: string; removed: number; oversized: number } {
  let removed = 0;
  let oversized = 0;
  const bad = (url: string) => {
    if (!isDataUri(url) || hasPlaceholder(url) || isFontDataUri(url)) return false;
    const r = checkImageDataUri(url);
    if (r.ok) return false;
    if (r.tooLarge) oversized++;
    return true;
  };
  const find = makeFinder(css);
  const parts: string[] = [];
  let last = 0;
  const re = /url\(/gi;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    let i = m.index + 4;
    while (i < css.length && /\s/.test(css[i]!)) i++;
    const q = css[i];
    let value: string;
    let close: number; // índice del ")"
    if (q === '"' || q === "'") {
      const endQuote = find(q, i + 1);
      if (endQuote === -1) continue;
      let j = endQuote + 1;
      while (j < css.length && /\s/.test(css[j]!)) j++;
      if (css[j] !== ")") continue; // no es url("...") bien cerrado: no es un data: legible
      value = css.slice(i + 1, endQuote);
      close = j;
    } else {
      close = find(")", i);
      if (close === -1) break; // sin ")" más adelante no puede haber más coincidencias
      value = css.slice(i, close);
    }
    re.lastIndex = close + 1;
    if (!bad(value)) continue;
    removed++;
    parts.push(css.slice(last, m.index), "url()");
    last = close + 1;
  }
  parts.push(css.slice(last));
  let out = parts.join("");
  out = out.replace(/@import\s*(?:"([^"]*)"|'([^']*)')/gi, (whole, a?: string, b?: string) => {
    if (!bad(a ?? b ?? "")) return whole;
    removed++;
    return '@import ""';
  });
  return { css: out, removed, oversized };
}
