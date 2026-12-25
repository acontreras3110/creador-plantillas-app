import Handlebars from "handlebars";
import { z } from "zod";
import type { Template } from "@/db/schema";
import { HttpError } from "./http";
import { PdfFormat } from "./schemas";
import { sanitizeTemplateHtml } from "./template";

/**
 * Render SEGURO de una plantilla con datos del usuario. Capas:
 *  1. Datos validados (solo strings / listas de strings, con límites de tamaño).
 *  2. Handlebars escapa `{{x}}` (& < > " ' ` =): un valor "<script>" sale como TEXTO.
 *     Instancia aislada (create) y sin acceso al prototipo (por defecto desde 4.6).
 *  3. La salida se vuelve a sanear (por si la plantilla usa `{{{x}}}` sin escapar).
 *  4. Playwright: sin JavaScript y sin red (pdf.ts).
 */
const hb = Handlebars.create();

// Helper de las plantillas existentes: {{#ifEquals medio-pago 1}}...{{else}}...{{/ifEquals}}.
// Los datos del formulario son strings y el literal puede ser número: se compara como texto.
hb.registerHelper("ifEquals", function (this: unknown, a: unknown, b: unknown, options: Handlebars.HelperOptions) {
  return String(a ?? "") === String(b ?? "") ? options.fn(this) : options.inverse(this);
});

// `{{log x}}` escribiría datos del usuario en la consola (los logs): fuera, con la instancia aislada.
hb.unregisterHelper("log");

// Tope por render: las listas anidadas multiplican (500 filas ^ 3 = 125 M de vueltas) y un bloque
// grande repetido cientos de veces llena la memoria. Cuenta TODAS las vueltas de cualquier `each`.
// Las vueltas internas se cuentan otra vez dentro del bloque que las contiene (sobreestima los
// caracteres como mucho x profundidad): por eso el tope es holgado frente a una plantilla legítima.
const MAX_ITERATIONS = 100_000;
const MAX_CHARS = 20_000_000;
let spent = { iterations: 0, chars: 0 }; // el render es síncrono: un solo render a la vez

const builtinEach = hb.helpers.each as Handlebars.HelperDelegate;
hb.registerHelper("each", function (this: unknown, context: unknown, options: Handlebars.HelperOptions) {
  const fn = options?.fn;
  if (!fn) return builtinEach.call(this, context, options); // uso inválido: que falle como siempre
  const counted = (c: unknown, o?: Handlebars.HelperOptions) => {
    const out = fn(c, o);
    spent.iterations++;
    spent.chars += out.length;
    if (spent.iterations > MAX_ITERATIONS || spent.chars > MAX_CHARS) {
      throw new HttpError(422, "La plantilla genera demasiado contenido (listas anidadas o bloques repetidos)", "plantilla_demasiado_grande");
    }
    return out;
  };
  return builtinEach.call(this, context, { ...options, fn: counted });
});

const Text = z.string().max(10_000);
export const RenderInput = z.object({
  data: z.record(z.string().max(100), z.union([Text, z.array(z.record(z.string().max(100), Text)).max(500)])),
});
export type RenderData = z.infer<typeof RenderInput>["data"];

/** Cuerpo de /pdf: además de los datos, en qué formatos devolver también el contenido del PDF. */
export const PdfInput = RenderInput.extend({ formats: z.array(PdfFormat).max(3).optional() });

const isEmpty = (v: RenderData[string] | undefined) =>
  v === undefined || (typeof v === "string" ? v.trim() === "" : v.length === 0);

/**
 * El formulario manda claves planas ("direccion.calle") y Handlebars busca direccion -> calle.
 * Si `direccion` ya es un valor o una lista, se respeta. Solo se baja por propiedades propias.
 */
function nestDottedKeys(flat: RenderData): Record<string, unknown> {
  const context: Record<string, unknown> = { ...flat };
  for (const [key, value] of Object.entries(flat)) {
    const parts = key.split(".");
    const last = parts.pop()!;
    let node: Record<string, unknown> | null = parts.length ? context : null;
    for (const part of parts) {
      if (!Object.hasOwn(node!, part)) node![part] = {};
      const next: unknown = node![part];
      node = typeof next === "object" && next !== null && !Array.isArray(next) ? (next as Record<string, unknown>) : null;
      if (!node) break;
    }
    if (node) node[last] = value;
  }
  return context;
}

/**
 * `requireAll: false` = VISTA PREVIA (el usuario aún escribe): no exige los obligatorios y
 * los que faltan salen vacíos. Todo lo demás es el mismo camino que el PDF.
 */
export function renderTemplate(
  template: Pick<Template, "variables"> & { html: string },
  data: RenderData,
  { requireAll = true }: { requireAll?: boolean } = {},
): string {
  const missing = requireAll ? template.variables.filter((v) => v.required && isEmpty(data[v.key])) : [];
  if (missing.length) {
    const labels = missing.map((v) => v.label).join(", ");
    throw new HttpError(422, `Faltan datos obligatorios: ${labels}`, `faltan_obligatorios:${missing.length}`);
  }

  // Solo las claves de la plantilla (lo demás que llegue se ignora).
  const known = new Set(template.variables.map((v) => v.key));
  const context = nestDottedKeys(Object.fromEntries(Object.entries(data).filter(([k]) => known.has(k))));

  let output: string;
  spent = { iterations: 0, chars: 0 };
  try {
    output = hb.compile(template.html)(context);
  } catch (e) {
    if (e instanceof HttpError) throw e; // el tope de `each`
    // Helper desconocido ({{#formatoFecha}}), etc.
    // El mensaje de Handlebars cita trozos de la plantilla: al cliente sí, al log no.
    const detail = e instanceof Error ? e.message : String(e);
    throw new HttpError(422, `No se pudo renderizar: ${detail}`, "render_fallido");
  }
  return sanitizeTemplateHtml(output);
}
