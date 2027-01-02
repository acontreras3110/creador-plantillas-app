import { Parser } from "htmlparser2";

/**
 * Encabezado y pie de página.
 *
 * Van DENTRO de la plantilla, marcados con `data-pdf-header` / `data-pdf-footer`, así que se editan,
 * guardan y rellenan como el resto. Al generar el PDF se SACAN del documento y se entregan a
 * Chromium, que los repite en cada página y completa `.pageNumber` y `.totalPages`.
 */
export type PdfParts = {
  body: string;
  header: string | null;
  footer: string | null;
  styles: string;
  /** Márgenes elegidos en el editor (`<style data-pdf-margins>`), en px. */
  margins: { top?: number; bottom?: number };
  /** Ancho de la hoja elegida, en px: a ese ancho se miden el encabezado y el pie. */
  pageWidth: number;
};

const cmToPx = (cm: string | undefined) => (cm && Number.isFinite(Number(cm)) ? Math.round((Number(cm) * 96) / 2.54) : undefined);

type Range = { start: number; end: number };

const LETTER_WIDTH = 816; // Carta y Oficio (8,5 in)
const A4_WIDTH = 794; //     210 mm

export function splitHeaderFooter(html: string): PdfParts {
  const found: { header?: Range; footer?: Range } = {};
  const styles: string[] = [];
  let open = null as { kind: "header" | "footer"; name: string; start: number; depth: number } | null;
  let styleStart = -1;
  let margins: PdfParts["margins"] = {};
  let size: string | undefined; // `data-pdf-size` (ver pageSize.ts en web/)

  const parser = new Parser({
    onopentag(name, attribs) {
      if (name === "style") styleStart = parser.startIndex;
      if (name === "style") size ??= attribs["data-pdf-size"]?.toLowerCase();
      if (name === "style" && "data-pdf-margins" in attribs) {
        margins = { top: cmToPx(attribs["data-top"]), bottom: cmToPx(attribs["data-bottom"]) };
      }
      if (open) {
        if (name === open.name) open.depth++;
        return;
      }
      const kind = "data-pdf-header" in attribs ? "header" : "data-pdf-footer" in attribs ? "footer" : null;
      if (kind && !found[kind]) open = { kind, name, start: parser.startIndex, depth: 1 };
    },
    onclosetag(name) {
      if (name === "style" && styleStart >= 0) {
        styles.push(html.slice(styleStart, parser.endIndex + 1));
        styleStart = -1;
      }
      if (!open || name !== open.name || --open.depth > 0) return;
      found[open.kind] = { start: open.start, end: parser.endIndex };
      open = null;
    },
  });
  parser.write(html);
  parser.end();

  const slice = (r?: Range) => (r ? html.slice(r.start, r.end + 1) : null);
  // Cortar de atrás hacia delante para que los índices sigan valiendo.
  let body = html;
  for (const r of [found.header, found.footer].filter((r) => r !== undefined).sort((a, b) => b.start - a.start)) {
    body = body.slice(0, r.start) + body.slice(r.end + 1);
  }
  // Como en la web: el tamaño elegido; si no hay, el del `@page` del documento.
  const a4 = size ? size === "a4" : /@page[^{]*\{[^}]*\bsize\s*:\s*A4\b/i.test(html);
  return {
    body,
    margins,
    pageWidth: a4 ? A4_WIDTH : LETTER_WIDTH,
    header: slice(found.header),
    footer: slice(found.footer),
    // @page es del documento, no de las cajas de encabezado y pie.
    styles: styles.join("\n").replace(/@page[^{]*\{[^{}]*\}/gi, ""),
  };
}

const EDGE = 20; // px entre el borde del papel y el encabezado / pie
const GAP = 16; //  px entre el encabezado / pie y el contenido

/** Documento aislado que Chromium usa como encabezado o pie (no hereda nada de la página). */
export function marginTemplate(part: string | null, styles: string, side: "top" | "bottom"): string {
  if (!part) return "<span></span>"; // vacío: si no, Chromium pone su fecha y título
  return `${styles}<style>
    #header, #footer { padding: 0 !important; margin: 0 !important; -webkit-print-color-adjust: exact; }
  </style><div style="width: 100%; display: flow-root; font-size: 12px; padding-${side}: ${EDGE}px">${part}</div>`;
}

/** Margen que hay que reservar en cada página para una caja de `height` px (0 = no hay). */
export const reservedMargin = (height: number) => (height > 0 ? Math.ceil(height) + GAP : 0);

/** Tope de margen superior + inferior: alto de Carta (1056 px) menos 200 px para el contenido. */
export const MAX_VERTICAL_MARGINS = 856;

/** Márgenes finales. Con márgenes elegidos se respetan, salvo que el encabezado / pie necesite más sitio. */
export function effectiveMargins(top: number, bottom: number, chosen: PdfParts["margins"] = {}) {
  const margin = (reserved: number, user?: number) => (user === undefined ? reserved || 48 : Math.max(reserved, user));
  return { top: margin(top, chosen.top), bottom: margin(bottom, chosen.bottom) };
}

/**
 * CSS solo para el PDF con encabezado/pie: reserva los márgenes (ver `addMarginCss`)
 * y quita a `.page` (la hoja de la plantilla base) la altura fija que daría una página en blanco.
 */
export function marginCss(top: number, bottom: number, chosen: PdfParts["margins"] = {}): string {
  const margins = effectiveMargins(top, bottom, chosen);
  return `<style>
  @page { margin-top: ${margins.top}px !important; margin-bottom: ${margins.bottom}px !important; }
  .page { min-height: 0 !important; padding-top: 0 !important; padding-bottom: 0 !important; }
</style>`;
}

/**
 * Añade el CSS de márgenes al PRINCIPIO y al final del documento. Entre dos `@page` con `!important`,
 * Chromium respeta el PRIMERO (al revés que en CSS normal): solo al final perdía contra el
 * `<style data-pdf-margins>` de la plantilla y el contenido quedaba debajo del encabezado.
 * La copia final cubre el caso normal y que Chromium corrija ese comportamiento.
 *
 * No se buscan <head> ni <body>: ese texto puede estar en un comentario o en el CSS.
 */
export function addMarginCss(html: string, css: string): string {
  // Detrás del doctype (antes de él activaría el modo quirks); solo puede precederle
  // espacio o comentarios, cada uno cortado en su primer `-->`. Sin doctype, al principio.
  const at = /^(?:\s|<!--(?:(?!-->)[\s\S])*-->)*<!doctype[^>]*>/i.exec(html)?.[0].length ?? 0;
  return html.slice(0, at) + css + html.slice(at) + css;
}
