import { z } from "zod";
import { MAX_PDF_MB } from "./pdfExtractInput";

// Empieza por letra; letras, números, "_" y "-" (válido en Handlebars y seguro en un
// atributo HTML). Se aceptan guiones/mayúsculas para coincidir con los datos de origen.
// El punto separa tramos ("direccion.calle") y cada tramo empieza por letra.
export const VariableKey = z
  .string()
  .max(50, "Clave demasiado larga (máx. 50)")
  .regex(/^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z][A-Za-z0-9_-]*)*$/, "Clave inválida (letras, números, _ o -, puntos entre palabras)");

export const TemplateVariable = z.object({
  key: VariableKey,
  label: z.string().trim().min(1).max(100),
  required: z.boolean().default(true),
});

/** Sección por niveles. Acepta "a > b" o "a/b" y la guarda como "a/b". */
export const Folder = z
  .string()
  .max(300, "La sección es demasiado larga (máx. 300)")
  .default("")
  .transform((value) =>
    value
      .split(/[>/]/)
      .map((level) => level.trim().replace(/\s+/g, " "))
      .filter(Boolean)
      .join("/"),
  );

export const TemplateInput = z.object({
  name: z.string().trim().min(1).max(150),
  folder: Folder,
  // Las imágenes van dentro del HTML (data:), porque el PDF se genera sin red.
  html: z.string().max(3_000_000, "La plantilla es demasiado grande (máx. 3 MB, imágenes incluidas)"),
  variables: z.array(TemplateVariable).max(200).default([]),
});

// Molde de datos: { clave: "", lista: [{ campo: "" }] }. Recursivo (a.b -> { a: { b: "" } }).
export const DataMapping = z.record(z.string(), z.any()).meta({
  description: "Molde de datos para rellenar la plantilla: cada variable con \"\" y cada lista con un elemento de ejemplo",
  example: { asegurado: "", "tipo-poliza": "", coberturas: [{ codigo: "", descripcion: "" }] },
});

export const TemplateOut = z.object({
  id: z.number().int(),
  name: z.string(),
  folder: z.string(),
  html: z.string(),
  variables: z.array(TemplateVariable),
  dataMapping: DataMapping,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const TemplateSummary = TemplateOut.omit({ html: true });
export const TemplateList = z.object({ items: z.array(TemplateSummary) });

export const PdfFormat = z.enum(["markdown", "text", "json"]);
export type PdfFormat = z.infer<typeof PdfFormat>;

export const PdfExtracted = z.object({
  markdown: z.string().optional(),
  text: z.string().optional(),
  json: z.string().optional().meta({ description: "JSON indentado: páginas y sus elementos de texto" }),
});
export type PdfExtracted = z.infer<typeof PdfExtracted>;

export const PdfOut = z.object({
  filename: z.string(),
  pdfBase64: z.string(),
  extracted: PdfExtracted.optional().meta({ description: "Solo si se pidieron `formats`" }),
  extractionError: z.string().optional().meta({ description: "La extracción falló o quedó incompleta (el PDF sí va)" }),
});

/** Entrada de `POST /api/documents/extract`: un PDF ya hecho (no se genera nada). */
export const PdfExtractInput = z.object({
  pdfBase64: z.string().min(1).meta({ description: `PDF en Base64 (solo el Base64, sin prefijo \`data:\`). Máx. ${MAX_PDF_MB} MB ya decodificado` }),
});

/** Salida de `POST /api/documents/extract`: los tres formatos, o `extractionError` si no se pudo. */
export const PdfExtractOut = z.object({
  extracted: PdfExtracted.optional(),
  extractionError: z.string().optional().meta({ description: "La extracción falló o quedó incompleta" }),
});

export const RenderOut = z.object({ html: z.string() });

export const HealthOut = z.object({
  status: z.enum(["ok", "error"]),
  db: z.enum(["ok", "error"]),
  chromium: z.enum(["sin_arrancar", "arrancando", "conectado", "desconectado", "error"]),
  detail: z.string().optional(),
});

export const ApiError = z.object({ detail: z.string() });
