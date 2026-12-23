import { describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES, isValidImageDataUri, neutralizeCssDataUrls } from "@/lib/imageData";
import { sanitizeTemplateHtml } from "@/lib/template";

/** Imágenes mínimas REALES (cabeceras correctas) para comprobar que se conservan. */
const b64 = (bytes: number[] | Buffer | string) => Buffer.from(bytes as never).toString("base64");
const PNG = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = b64([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const GIF = b64("GIF89a\x01\x00\x01\x00");
const WEBP = b64("RIFF\x04\x00\x00\x00WEBPVP8 ");
const PHP = b64("<?php system($_GET['c']); ?>");
const CLEAN_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="red"/><use href="#a"/></svg>';
const svgUri = (svg: string) => `data:image/svg+xml;base64,${b64(svg)}`;

describe("isValidImageDataUri", () => {
  it.each([
    [`data:image/png;base64,${PNG}`],
    [`data:image/jpeg;base64,${JPEG}`],
    [`data:image/jpg;base64,${JPEG}`],
    [`data:image/gif;base64,${GIF}`],
    [`data:image/webp;base64,${WEBP}`],
    [`data:image/png;charset=utf-8;base64,${PNG}`],
    [svgUri(CLEAN_SVG)],
    [`data:image/svg+xml;utf8,${encodeURIComponent(CLEAN_SVG)}`],
  ])("válida: %s", (uri) => expect(isValidImageDataUri(uri)).toBe(true));

  it.each([
    ["PHP disfrazado de JPEG", `data:image/jpeg;base64,${PHP}`],
    ["PNG declarado como JPEG", `data:image/jpeg;base64,${PNG}`],
    ["JPEG declarado como PNG", `data:image/png;base64,${JPEG}`],
    ["text/html", `data:text/html;base64,${b64("<script>1</script>")}`],
    ["application/x-php", `data:application/x-php;base64,${PHP}`],
    ["sin MIME", `data:;base64,${PNG}`],
    ["base64 inválido", "data:image/png;base64,@@@@"],
    ["vacía", "data:image/png;base64,"],
    ["SVG con script", svgUri('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ["SVG con onload", svgUri('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')],
    ["SVG con foreignObject", svgUri("<svg><foreignObject><div/></foreignObject></svg>")],
    ["SVG con href externo", svgUri('<svg><image href="http://evil.test/x.png"/></svg>')],
    ["SVG con xlink:href externo", svgUri('<svg><use xlink:href="http://evil.test/x.svg#a"/></svg>')],
    ["SVG con url() externa", svgUri('<svg><rect style="fill:url(https://evil.test/x)"/></svg>')],
    ["SVG con javascript:", svgUri('<svg><a href="java&#x73;cript:alert(1)"><text>x</text></a></svg>')],
    ["SVG con entidad", svgUri('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg>&x;</svg>')],
    ["texto que no es SVG", svgUri("<?php echo 1; ?>")],
    ["SVG en texto con script", `data:image/svg+xml,${encodeURIComponent("<svg><script>1</script></svg>")}`],
  ])("inválida: %s", (_n, uri) => expect(isValidImageDataUri(uri)).toBe(false));

  it("rechaza imágenes por encima del tope", () => {
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(MAX_IMAGE_BYTES)]);
    expect(isValidImageDataUri(`data:image/jpeg;base64,${big.toString("base64")}`)).toBe(false);
  });
});

describe("neutralizeCssDataUrls", () => {
  it("quita solo el url() inválido y conserva el válido y las URLs http", () => {
    const css = `a{background:url(data:image/png;base64,${PNG})} b{background:url("data:text/html,<script>")} c{background:url(https://x.test/a.png)}`;
    expect(neutralizeCssDataUrls(css)).toEqual({
      css: `a{background:url(data:image/png;base64,${PNG})} b{background:url()} c{background:url(https://x.test/a.png)}`,
      removed: 1,
      oversized: 0,
    });
  });
  it("neutraliza @import de data:", () => {
    expect(neutralizeCssDataUrls('@import "data:text/css,a{}";').css).toBe('@import "";');
  });
});

describe("saneado de HTML con imágenes data:", () => {
  const valid = `<p>Hola</p><img src="data:image/png;base64,${PNG}"><img src="data:image/jpeg;base64,${JPEG}" alt="x">`;
  it("conserva byte a byte una plantilla con imágenes válidas", () => {
    expect(sanitizeTemplateHtml(valid)).toBe(valid);
  });
  it("conserva un SVG limpio y un fondo CSS válido", () => {
    const html = `<img src="${svgUri(CLEAN_SVG)}"><div style="background:url(data:image/gif;base64,${GIF})"></div><style>.a{background:url(data:image/webp;base64,${WEBP})}</style>`;
    expect(sanitizeTemplateHtml(html)).toBe(html);
  });
  it("elimina el src con PHP disfrazado de JPEG", () => {
    const out = sanitizeTemplateHtml(`<p>a</p><img src="data:image/jpeg;base64,${PHP}" alt="x"><p>b</p>`);
    expect(out).toBe('<p>a</p><img alt="x"><p>b</p>');
  });
  it("elimina PNG declarado como JPEG, data:text/html y data:application/*", () => {
    expect(sanitizeTemplateHtml(`<img src="data:image/jpeg;base64,${PNG}">`)).toBe("<img>");
    expect(sanitizeTemplateHtml('<img src="data:text/html,<b>x</b>">')).toBe("<img>");
    expect(sanitizeTemplateHtml(`<a href="data:application/x-php;base64,${PHP}">d</a>`)).toBe("<a>d</a>");
  });
  it("elimina SVG con script/onload/foreignObject/href externo", () => {
    for (const svg of [
      "<svg><script>1</script></svg>",
      '<svg onload="1"/>',
      "<svg><foreignObject/></svg>",
      '<svg><image href="http://evil.test/a.png"/></svg>',
    ]) {
      expect(sanitizeTemplateHtml(`<img src="${svgUri(svg)}">`)).toBe("<img>");
    }
  });
  it("elimina imágenes por encima del tope", () => {
    const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(MAX_IMAGE_BYTES)]);
    expect(sanitizeTemplateHtml(`<img src="data:image/png;base64,${big.toString("base64")}">`)).toBe("<img>");
  });
  it("srcset: un candidato inválido quita el atributo", () => {
    expect(sanitizeTemplateHtml(`<img srcset="data:image/png;base64,${PNG} 1x, data:image/jpeg;base64,${PHP} 2x">`)).toBe("<img>");
  });
  it("neutraliza url(data:) inválido en style y en <style>, sin tocar lo demás", () => {
    expect(sanitizeTemplateHtml(`<div style="color:red;background:url(data:image/jpeg;base64,${PHP})">x</div>`)).toBe(
      '<div style="color:red;background:url()">x</div>',
    );
    expect(sanitizeTemplateHtml(`<style>.a{color:red;background-image:url('data:text/html,<b>')}.b{margin:0}</style><p>x</p>`)).toBe(
      "<style>.a{color:red;background-image:url()}.b{margin:0}</style><p>x</p>",
    );
  });
  it("no toca URLs http(s) normales", () => {
    const html = '<img src="https://x.test/a.png"><a href="https://x.test">x</a><div style="background:url(https://x.test/b.png)"></div>';
    expect(sanitizeTemplateHtml(html)).toBe(html);
  });
});
