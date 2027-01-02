import { describe, expect, it } from "vitest";
import { addMarginCss, marginCss, splitHeaderFooter } from "../src/lib/headerFooter";

describe("márgenes elegidos en el editor", () => {
  const html = '<head><style data-pdf-margins data-top="3" data-bottom="0">@page{}</style></head><body></body>';

  it("los lee en px", () => {
    expect(splitHeaderFooter(html).margins).toEqual({ top: 113, bottom: 0 });
  });

  it("los respeta salvo que el encabezado o el pie necesiten más", () => {
    expect(marginCss(60, 40, { top: 113, bottom: 0 })).toContain("margin-top: 113px !important; margin-bottom: 40px");
    expect(marginCss(60, 0)).toContain("margin-top: 60px !important; margin-bottom: 48px");
  });
});

describe("dónde se añade el CSS de márgenes", () => {
  it("va detrás del doctype y otra vez al final, sin tocar <head> ni <body>", () => {
    const rest = "<html><head><style>@page{}</style></head><body></body></html>";
    expect(addMarginCss(`<!DOCTYPE html>${rest}`, "[css]")).toBe(`<!DOCTYPE html>[css]${rest}[css]`);
  });

  it("admite espacios y comentarios antes del doctype", () => {
    const start = "\n<!-- <head> -->\n<!-- otro --> <!doctype html>";
    expect(addMarginCss(`${start}<p></p>`, "[css]")).toBe(`${start}[css]<p></p>[css]`);
  });

  it("sin doctype al principio va en la posición 0", () => {
    for (const html of ["<p></p>", "<style></style><!DOCTYPE html><p></p>", "<!-- a --> x <!-- b --><!DOCTYPE html>"]) {
      expect(addMarginCss(html, "[css]")).toBe(`[css]${html}[css]`);
    }
  });
});

describe("ancho de la hoja para medir el encabezado y el pie", () => {
  const width = (html: string) => splitHeaderFooter(html).pageWidth;

  it("Carta y Oficio 816 px; A4 794 px", () => {
    expect(width("<p></p>")).toBe(816);
    expect(width('<style data-pdf-size="oficio"></style>')).toBe(816);
    expect(width('<style data-pdf-size="a4"></style>')).toBe(794);
    expect(width("<style>@page { size: A4; }</style>")).toBe(794);
    expect(width('<style>@page { size: A4; }</style><style data-pdf-size="letter"></style>')).toBe(816);
  });
});
