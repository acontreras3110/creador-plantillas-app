import Handlebars from "handlebars";
import { Parser } from "htmlparser2";
import type { DataMapping, Template, TemplateVariable } from "@/db/schema";
import { HttpError } from "./http";
import { dataUrlProblem, MAX_IMAGE_BYTES, neutralizeCssDataUrls } from "./imageData";
import { log } from "./logger";

/**
 * Saneado QUIRÚRGICO de un documento HTML completo (doctype, <style>, clases, Handlebars).
 *
 * Una allowlist (sanitize-html) reescribe todo el documento: pierde <style>, <head>, el
 * doctype y escapa Handlebars ({{> x}} -> {{&gt; x}}). Aquí se recorre el HTML con
 * htmlparser2, se anotan solo los RANGOS peligrosos y se cortan; el resto queda byte a byte.
 *
 * Se quita:
 *  - elementos que ejecutan código o cargan otros documentos/recursos (script, iframe, link...);
 *  - <meta http-equiv> (refresh/redirecciones);
 *  - atributos on* (onclick, onerror...), srcdoc y URLs javascript:/vbscript:/data:text/html;
 *  - `data:` que no sean una imagen válida (MIME permitido + magic bytes + tope + SVG inerte, ver
 *    imageData.ts) en src/srcset/poster/href y en url(...) de style y <style>: se quitan (el
 *    atributo, o solo ese url()), sin rechazar la petición. Excepciones: una imagen auténtica de más
 *    de 1,5 MB SÍ se rechaza al guardar (413 imagen_grande, no se recorta en silencio); valores con
 *    `{{...}}` no se validan (se revalida tras renderizar); fuentes `data:` se conservan en url() de CSS.
 * Se conserva: <style>, style/class, imágenes data: válidas, comentarios, Handlebars.
 * Segunda capa (paso 6): Playwright renderiza sin JS y sin red.
 */
const DROP_ELEMENTS = new Set(["script", "iframe", "frame", "frameset", "object", "embed", "applet", "base", "link", "noscript"]);
const VOID_ELEMENTS = new Set(["base", "link", "embed", "frame", "meta"]);
const BAD_URL = /^(javascript|vbscript|data:text\/html)/i;

function isBadAttribute(name: string, value: string): boolean {
  if (name.startsWith("on") || name === "srcdoc") return true;
  // ❌ Fiarse de "data:image/jpeg": puede ser PHP/HTML disfrazado. ✅ Se valida el contenido real.
  if (dataUrlProblem(name, value) !== null) return true;
  // Quitar espacios/controles: "java\tscript:" también lo ejecuta el navegador.
  return BAD_URL.test(value.replace(/[\s\u0000-\u001f]+/g, ""));
}

const escapeAttr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

type Cut = { start: number; end: number; replacement: string };

export const sanitizeTemplateHtml = (html: string): string => sanitizeWithStats(html).html;

const MAX_PASSES = 10;

/** Igual, contando lo quitado (para el log al guardar). `tags` solo lleva nombres de la lista negra. */
export function sanitizeWithStats(html: string) {
  let out = html;
  let elements = 0;
  let attributes = 0;
  let oversized = 0;
  const tags = new Set<string>();
  // Se repite hasta que no cambie nada: al cortar, los trozos que quedan pueden juntarse y
  // formar una etiqueta nueva ("<<link>script>" -> "<script>").
  for (let i = 0; i < MAX_PASSES; i++) {
    // htmlparser2 lee "<![CDATA[" hasta "]]>"; el navegador (en HTML) cierra en el primer ">"
    // y ejecutaría lo que hubiera detrás. Se quita el delimitador.
    const pass = sanitizePass(out.replace(/<!\[CDATA\[/g, ""));
    oversized += pass.oversized;
    if (pass.html === out) return { html: out, elements, tags: [...tags], attributes, oversized };
    out = pass.html;
    elements += pass.tags.length;
    attributes += pass.attributes;
    pass.tags.forEach((t) => tags.add(t));
  }
  throw new HttpError(422, "El HTML no se puede sanear", "html_no_saneable");
}

function sanitizePass(html: string) {
  const cuts: Cut[] = [];
  const tags: string[] = [];
  let attributes = 0;
  let oversized = 0; // imágenes auténticas por encima de MAX_IMAGE_BYTES (se quitan; al guardar -> 413)
  // Elemento que se está cortando entero (p. ej. <script>...</script>). Se anota el tipo
  // explícito: TS no "ve" que los callbacks lo modifican y lo estrecharía a `null`.
  let dropping = null as { name: string; start: number; depth: number } | null;
  // <form> dentro de otro <form>: htmlparser2 lo ignora (no llega a onopentag), pero dentro
  // de <svg> el navegador sí lo crea con sus atributos.
  let ignored = null as { start: number; bad: number } | null;
  let reported = false;
  let ended = false;
  // Rango del texto del <style> abierto (start -1 = aún sin texto).
  let styleText = null as { start: number; end: number } | null;

  const flushStyle = () => {
    const range = styleText;
    styleText = null;
    if (!range || range.start < 0) return;
    const fixed = neutralizeCssDataUrls(html.slice(range.start, range.end + 1));
    if (!fixed.removed) return;
    attributes += fixed.removed;
    oversized += fixed.oversized;
    cuts.push({ start: range.start, end: range.end, replacement: fixed.css });
  };

  const cutIgnored = (end: number) => {
    if (ignored?.bad && !dropping) {
      attributes += ignored.bad;
      cuts.push({ start: ignored.start, end, replacement: "" });
    }
    ignored = null;
  };

  // htmlparser2 deja startIndex desfasado tras un cierre como "</div >": se fija con la
  // posición exacta del tokenizer para que los cortes empiecen justo en el "<".
  class PositionedParser extends Parser {
    override onopentagname(start: number, endIndex: number) {
      this.startIndex = start - 1;
      reported = false;
      super.onopentagname(start, endIndex);
      ignored = reported ? null : { start: start - 1, bad: 0 };
    }
    override onopentagend(endIndex: number) {
      cutIgnored(endIndex);
      super.onopentagend(endIndex);
    }
    override onselfclosingtag(endIndex: number) {
      cutIgnored(endIndex);
      super.onselfclosingtag(endIndex);
    }
    override onclosetag(start: number, endIndex: number) {
      this.startIndex = start - 2;
      super.onclosetag(start, endIndex);
      // `</p a="><x y='">`: htmlparser2 cierra en el primer ">" y el navegador respeta las
      // comillas. Se quita esa basura para que ambos lean lo mismo.
      const gt = html.indexOf(">", endIndex);
      const alreadyCut = (cuts[cuts.length - 1]?.end ?? -1) >= endIndex;
      if (gt === -1 || dropping || alreadyCut) return;
      if (/["'<]/.test(html.slice(endIndex, gt))) cuts.push({ start: endIndex, end: gt - 1, replacement: "" });
    }
  }

  const parser = new PositionedParser(
    {
      onopentagname() {
        reported = true;
      },
      onattribute(name, value) {
        if (dataUrlProblem(name, value) === "too_large") oversized++;
        if (ignored && isBadAttribute(name, value)) ignored.bad++;
      },
      onopentag(name, attribs) {
        const start = parser.startIndex;
        const end = parser.endIndex;
        if (dropping) {
          if (name === dropping.name) dropping.depth++;
          return;
        }
        const isMetaRedirect = name === "meta" && "http-equiv" in attribs;
        if (DROP_ELEMENTS.has(name) || isMetaRedirect) {
          tags.push(name);
          if (VOID_ELEMENTS.has(name)) cuts.push({ start, end, replacement: "" });
          else dropping = { name, start, depth: 1 };
          return;
        }
        // style="background:url(data:...)": solo se neutraliza el url() inválido, el resto se queda.
        let styleFixed = 0;
        const entries = Object.entries(attribs).map(([n, v]): [string, string] => {
          if (n !== "style" || isBadAttribute(n, v)) return [n, v];
          const fixed = neutralizeCssDataUrls(v);
          styleFixed += fixed.removed;
          oversized += fixed.oversized;
          return [n, fixed.css];
        });
        if (styleFixed || entries.some(([n, v]) => isBadAttribute(n, v))) {
          attributes += styleFixed + entries.filter(([n, v]) => isBadAttribute(n, v)).length;
          // Solo ESTA etiqueta se reescribe (sin los atributos peligrosos).
          const kept = entries
            .filter(([n, v]) => !isBadAttribute(n, v))
            .map(([n, v]) => (v === "" ? ` ${n}` : ` ${n}="${escapeAttr(v)}"`))
            .join("");
          const selfClosing = html.slice(start, end + 1).endsWith("/>");
          cuts.push({ start, end, replacement: `<${name}${kept}${selfClosing ? " /" : ""}>` });
        }
        if (name === "style") styleText = { start: -1, end: -1 };
      },
      ontext() {
        // Contenido de <style>: se acumula el rango (puede llegar en trozos) y se sanea al cerrar.
        if (!styleText || dropping) return;
        if (styleText.start < 0) styleText.start = parser.startIndex;
        styleText.end = parser.endIndex;
      },
      onclosetag(name, isImplied) {
        if (name === "style" && !dropping) flushStyle();
        if (!dropping || name !== dropping.name) return;
        if (--dropping.depth > 0) return;
        // Nunca se cerró (falta </script>, <object> suelto): se corta hasta el final, abajo.
        // Su contenido no se ha saneado, así que no se puede conservar.
        if (ended) return;
        let end: number;
        if (!isImplied) {
          // "</script x>": endIndex apunta al final del nombre, no al ">".
          const gt = html.indexOf(">", parser.endIndex);
          end = gt === -1 ? html.length - 1 : gt;
        } else if (parser.startIndex === dropping.start) {
          end = parser.endIndex; // <object/> dentro de <svg>
        } else {
          // Lo cierra otra etiqueta (p. ej. </div>): se corta hasta justo antes y se sigue saneando.
          end = parser.startIndex - 1;
        }
        cuts.push({ start: dropping.start, end, replacement: "" });
        dropping = null;
      },
    },
    { decodeEntities: true },
  );
  parser.write(html);
  ended = true;
  parser.end();
  flushStyle(); // <style> sin cerrar
  if (dropping) cuts.push({ start: dropping.start, end: html.length - 1, replacement: "" });

  cuts.sort((a, b) => a.start - b.start);
  const overlap = cuts.some((c, i) => i > 0 && c.start <= cuts[i - 1]!.end);
  let out: string;
  if (overlap) {
    // Cortes solapados (raro): se conserva el comportamiento de siempre, de atrás hacia delante.
    out = html;
    for (const c of [...cuts].reverse()) out = out.slice(0, c.start) + c.replacement + out.slice(c.end + 1);
  } else {
    // Sin solapes: un único join (antes cada corte reconstruía el HTML entero: O(n²)).
    const parts: string[] = [];
    let pos = 0;
    for (const c of cuts) {
      parts.push(html.slice(pos, c.start), c.replacement);
      pos = c.end + 1;
    }
    parts.push(html.slice(pos));
    out = parts.join("");
  }
  return { html: out, tags, attributes, oversized };
}

/**
 * Analiza la plantilla con el AST de Handlebars (igual que web/src/feature/html-template/analyze.ts).
 * Devuelve, en orden de aparición, cada variable de primer nivel:
 *   null      -> valor          {{cliente}}, {{#if monto}}, {{#ifEquals medio-pago 1}}
 *   string[]  -> lista + campos {{#each coberturas}} {{this.codigo}} {{descripcion}} {{/each}}
 * (@index, @first... y {{this}} solo no son campos.) 422 si no es Handlebars válido.
 *
 * Claves peligrosas (`__proto__`, `constructor`, `prototype` en CUALQUIER segmento de la ruta):
 * con `strict` (al guardar) -> 422; sin `strict` (leer filas viejas) se ignoran. Así nunca se
 * construye un objeto con esas claves a partir del HTML (contaminación de Object.prototype).
 */
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const isDangerousPath = (p: hbs.AST.PathExpression) => p.parts.some((s) => DANGEROUS_KEYS.has(String(s))) || DANGEROUS_KEYS.has(p.original);
const dangerousKey = () => new HttpError(422, "Nombre de variable no permitido (__proto__, constructor, prototype)", "variable_no_permitida");

export function analyzeVariables(html: string, { strict = true } = {}): Map<string, string[] | null> {
  let program: hbs.AST.Program;
  try {
    program = Handlebars.parse(html);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    throw new HttpError(422, `Plantilla Handlebars inválida: ${detail}`, "handlebars_invalido");
  }
  const found = new Map<string, string[] | null>();

  // `list` = clave de la lista si estamos dentro de su {{#each}}.
  const visitExpr = (expr: hbs.AST.Expression, list: string | null) => {
    if (expr.type === "SubExpression") {
      (expr as hbs.AST.SubExpression).params.forEach((p) => visitExpr(p, list));
      return;
    }
    if (expr.type !== "PathExpression") return; // literales (1, "x") no son variables
    const path = expr as hbs.AST.PathExpression;
    if (path.data || path.parts.length === 0) return; // @index, {{this}}
    if (isDangerousPath(path)) {
      if (strict) throw dangerousKey();
      return;
    }
    if (list && path.depth === 0) {
      const fields = found.get(list);
      const field = path.parts.join("."); // "this.codigo" -> parts ["codigo"]
      if (strict && field.includes(".")) {
        throw new HttpError(422, `Campo con punto dentro de la lista ${list}: {{${path.original}}}. Usa campos simples`, "campo_anidado_en_lista");
      }
      if (fields && !fields.includes(field)) fields.push(field);
      return;
    }
    // `../x` (dentro de un each) sube al ámbito de fuera: variable de primer nivel (`../../x` también).
    const key = path.depth > 0 ? path.parts.join(".") : path.original;
    if (path.depth === 0 && (key === "this" || key.startsWith("this."))) return;
    if (!found.has(key)) found.set(key, null);
  };

  const visit = (node: hbs.AST.Node, list: string | null) => {
    if (node.type === "Program") {
      (node as hbs.AST.Program).body.forEach((n) => visit(n, list));
    } else if (node.type === "MustacheStatement") {
      const m = node as hbs.AST.MustacheStatement;
      if (m.params.length === 0) visitExpr(m.path as hbs.AST.Expression, list);
      else m.params.forEach((p) => visitExpr(p, list)); // {{helper a b}}: el path es el helper
    } else if (node.type === "BlockStatement") {
      const b = node as hbs.AST.BlockStatement;
      const first = b.params[0];
      if (b.path.original === "each" && !list && first?.type === "PathExpression") {
        const firstPath = first as hbs.AST.PathExpression;
        if (isDangerousPath(firstPath)) {
          if (strict) throw dangerousKey();
          return;
        }
        const key = firstPath.original;
        if (found.get(key) == null) found.set(key, []); // lista (aunque antes se viera como valor)
        if (b.program) visit(b.program, key);
      } else {
        b.params.forEach((p) => visitExpr(p, list));
        if (b.program) visit(b.program, list);
      }
      if (b.inverse) visit(b.inverse, list); // {{else}}: mismo ámbito de fuera
    }
  };

  visit(program, null);
  if (strict) rejectConflicts(found);
  return found;
}

/** {{a}} y {{a.b}} a la vez: `a` no puede ser texto (o lista) y objeto. */
function rejectConflicts(found: Map<string, unknown>) {
  for (const key of found.keys()) {
    const parts = key.split(".");
    for (let i = 1; i < parts.length; i++) {
      const prefix = parts.slice(0, i).join(".");
      if (found.has(prefix)) {
        throw new HttpError(422, `No se pueden usar a la vez {{${prefix}}} y {{${key}}}: cambia el nombre de una`, "variable_en_conflicto");
      }
    }
  }
}

/** Claves de primer nivel usadas (sin repetir, en orden de aparición). */
export const extractVariableKeys = (html: string) => [...analyzeVariables(html).keys()];

/** "a.b.c" -> { a: { b: { c: "" } } } (Handlebars resuelve {{a.b.c}} navegando objetos). */
function setPath(target: DataMapping, path: string) {
  const parts = path.split(".");
  // Defensa en profundidad (analyzeVariables ya las descarta): nunca escribir claves del prototipo.
  if (parts.some((p) => DANGEROUS_KEYS.has(p))) return;
  let node = target;
  for (const part of parts.slice(0, -1)) {
    // Object.hasOwn, no `in`/lectura directa: "get", "toString"... existen en Object.prototype.
    if (!Object.hasOwn(node, part) || typeof node[part] !== "object" || Array.isArray(node[part])) node[part] = {};
    node = node[part] as DataMapping;
  }
  const last = parts[parts.length - 1]!;
  if (!Object.hasOwn(node, last)) node[last] = "";
}

/**
 * Molde de datos para rellenar la plantilla: cada clave con "" y cada lista con UN elemento
 * de ejemplo con sus campos. Se calcula del HTML al guardar (columna `data_mapping`).
 *   { "asegurado": "", "coberturas": [{ "codigo": "", "descripcion": "" }] }
 */
export function buildDataMapping(html: string): DataMapping {
  const mapping: DataMapping = {};
  for (const [key, fields] of analyzeVariables(html, { strict: false })) {
    if (fields === null) {
      // Plana ("direccion.calle"), igual que la espera `data` al generar.
      mapping[key] = "";
    } else {
      const item: DataMapping = {};
      fields.forEach((f) => setPath(item, f));
      mapping[key] = fields.length > 0 ? [item] : [];
    }
  }
  return mapping;
}

/**
 * La fila tal como sale por la API: con `html` (leído de S3 o de la BD, ver `loadHtml`) y
 * `dataMapping`, y SIN `owner` ni `htmlKey` (datos internos). `dataMapping` sale de la columna
 * guardada; las filas legadas (null) lo derivan del html.
 */
export const toTemplateResponse = ({ owner: _owner, htmlKey: _key, dataMapping, html: _html, ...t }: Template, html: string) => ({
  ...t,
  html,
  dataMapping: dataMapping ?? buildDataMapping(html),
});

/**
 * Sanea el HTML y cruza los comodines usados con las definiciones recibidas:
 * - usado pero sin definir -> 422 (el formulario no sabría qué pedir);
 * - definido pero no usado  -> se descarta (el formulario solo pide lo necesario);
 * - clave definida dos veces -> 422.
 */
export function prepareTemplate(rawHtml: string, definitions: TemplateVariable[], { saving = true } = {}) {
  const seen = new Set<string>();
  for (const d of definitions) {
    if (seen.has(d.key)) throw new HttpError(422, `Variable duplicada: ${d.key}`, "variable_duplicada");
    seen.add(d.key);
  }

  const { html, elements, tags, attributes, oversized } = sanitizeWithStats(rawHtml);
  // Antes se recortaba en silencio (la imagen desaparecía al guardar): ahora se avisa. 413 como el resto de topes de tamaño.
  if (oversized) {
    throw new HttpError(
      413,
      `Una imagen pesa más de ${String(MAX_IMAGE_BYTES / 1024 / 1024).replace(".", ",")} MB. Redúcela o comprímela antes de insertarla.`,
      "imagen_grande",
    );
  }
  if (elements || attributes) {
    // Un borrador no se guarda y la vista previa lo manda a cada pausa: ahí solo en debug.
    const message = `Saneado: contenido peligroso quitado ${saving ? "al guardar" : "de un borrador"}`;
    log[saving ? "warn" : "debug"]("template.sanitize", message, {
      elementos: elements,
      atributos: attributes,
      etiquetas: tags.join(",") || undefined,
    });
  }
  const used = extractVariableKeys(html);
  const missing = used.filter((k) => !seen.has(k));
  if (missing.length) throw new HttpError(422, `Variables sin definir: ${missing.join(", ")}`, `variables_sin_definir:${missing.length}`);

  const usedSet = new Set(used);
  return { html, variables: definitions.filter((d) => usedSet.has(d.key)) };
}
