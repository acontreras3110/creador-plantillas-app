import { describe, expect, it } from "vitest";
import { analyzeVariables, buildDataMapping, prepareTemplate, sanitizeTemplateHtml } from "@/lib/template";

describe("analyzeVariables: ../ y campos anidados", () => {
  it("`../cliente` dentro de each es variable de primer nivel, no campo de la lista", () => {
    const m = analyzeVariables("{{#each coberturas}}{{this.codigo}} {{../cliente}}{{/each}}");
    expect([...m.entries()]).toEqual([["coberturas", ["codigo"]], ["cliente", null]]);
    expect(buildDataMapping("{{#each coberturas}}{{../cliente}}{{/each}}")).toEqual({ coberturas: [], cliente: "" });
  });
  it("`../../x` también", () => {
    expect(analyzeVariables("{{#each a}}{{../../x}}{{/each}}").get("x")).toBeNull();
  });
  it("`cliente` queda en las variables usadas (render conserva su valor)", () => {
    const { variables } = prepareTemplate("{{#each l}}{{this.c}}{{../cliente}}{{/each}}", [
      { key: "l", label: "L", required: false },
      { key: "cliente", label: "C", required: false },
    ]);
    expect(variables.map((v) => v.key)).toEqual(["l", "cliente"]);
  });
  it("campo con punto dentro de la lista -> 422 campo_anidado_en_lista (this.codigo sigue valiendo)", () => {
    expect(() => analyzeVariables("{{#each items}}{{cliente.nombre}}{{/each}}")).toThrowError(/Campo con punto/);
    try {
      analyzeVariables("{{#each items}}{{this.a.b}}{{/each}}");
    } catch (e) {
      expect((e as { status: number; code?: string }).status).toBe(422);
    }
    expect(analyzeVariables("{{#each items}}{{this.codigo}}{{/each}}").get("items")).toEqual(["codigo"]);
    // filas viejas (no strict): no revienta
    expect(analyzeVariables("{{#each items}}{{a.b}}{{/each}}", { strict: false }).get("items")).toEqual(["a.b"]);
  });
});

describe("saneado: rendimiento", () => {
  it("3 MB de <p onx> en < 3 s", () => {
    const html = "<p onx>".repeat(430_000);
    const t = Date.now();
    const out = sanitizeTemplateHtml(html);
    // Lineal: ~1 s en esta máquina (parseo incluido). Antes (O(n²)) eran minutos; 3 s deja margen de CI sin ocultar una regresión.
    expect(Date.now() - t).toBeLessThan(3000);
    expect(out).toBe("<p>".repeat(430_000));
  });
});
