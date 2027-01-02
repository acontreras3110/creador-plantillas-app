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
};

const cmToPx = (cm: string | undefined) => (cm && Number.isFinite(Number(cm)) ? Math.round((Number(cm) * 96) / 2.54) : undefined);

type Range = { start: number; end: number };

export function splitHeaderFooter(html: string): PdfParts {
  const found: { header?: Range; footer?: Range } = {};
  const styles: string[] = [];
  let open = null as { kind: "header" | "footer"; name: string; start: number; depth: number } | null;
  let styleStart = -1;
  let margins: PdfParts["margins"] = {};

  const parser = new Parser({
    onopentag(name, attribs) {
      if (name === "style") styleStart = parser.startIndex;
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
  return {
    body,
    margins,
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
export const reservedMargin = (height: number) => (height > 0 ? Math.min(Math.ceil(height) + GAP, 400) : 0);

/**
 * CSS solo para el PDF con encabezado/pie: reserva los márgenes (ver `addMarginCss`)
 * y quita a `.page` (la hoja de la plantilla base) la altura fija que daría una página en blanco.
 */
export function marginCss(top: number, bottom: number, chosen: PdfParts["margins"] = {}): string {
  // Con márgenes elegidos se respetan, salvo que el encabezado / pie necesite más sitio.
  const margin = (reserved: number, user?: number) => (user === undefined ? reserved || 48 : Math.max(reserved, user));
  return `<style>
  @page { margin-top: ${margin(top, chosen.top)}px !important; margin-bottom: ${margin(bottom, chosen.bottom)}px !important; }
  .page { min-height: 0 !important; padding-top: 0 !important; padding-bottom: 0 !important; }
</style>`;
}

/**
 * Añade el CSS de márgenes al PRINCIPIO y al final del documento. Entre dos `@page` con `!important`,
 * Chromium respeta el PRIMERO (al revés que en CSS normal): solo al final perdía contra el
 * `<style data-pdf-margins>` de la plantilla y el contenido quedaba debajo del encabezado.
 * La copia final cubre el caso normal y que Chromium corrija ese comportamiento.
 */
export function addMarginCss(html: string, css: string): string {
  // Detrás de <head> o <body>; nunca antes del doctype (activaría el modo quirks).
  const open = /<head\b[^>]*>/i.exec(html) ?? /<body\b[^>]*>/i.exec(html) ?? /^\s*<!doctype[^>]*>/i.exec(html);
  const at = open ? open.index + open[0].length : 0;
  const result = html.slice(0, at) + css + html.slice(at);
  return result.includes("</body>") ? result.replace("</body>", () => `${css}</body>`) : result + css;
}
