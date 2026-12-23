import { z } from "zod";
import { MAX_PDF_MB } from "./pdfExtractInput";
import * as S from "./schemas";
import { DocumentPdfInput, DocumentRenderInput } from "./documents";
import { PdfInput, RenderInput } from "./render";

const schemas = {
  TemplateVariable: S.TemplateVariable,
  TemplateInput: S.TemplateInput,
  TemplateOut: S.TemplateOut,
  TemplateSummary: S.TemplateSummary,
  TemplateList: S.TemplateList,
  ApiError: S.ApiError,
  RenderInput,
  PdfInput,
  DocumentRenderInput,
  DocumentPdfInput,
  PdfOut: S.PdfOut,
  PdfExtractInput: S.PdfExtractInput,
  PdfExtractOut: S.PdfExtractOut,
  HealthOut: S.HealthOut,
  RenderOut: S.RenderOut,
};
type Name = keyof typeof schemas;

const ref = (n: Name) => ({ $ref: `#/components/schemas/${n}` });
const content = (n: Name) => ({ "application/json": { schema: ref(n) } });
const err = { description: "Error", content: content("ApiError") };
const idParam = { name: "id", in: "path", required: true, schema: { type: "integer" } };
const ok = (n: Name) => ({ description: "OK", content: content(n) });

const PROTECTED = /^\/api\/(templates|documents)(\/|$)/;

/** Añade a las rutas protegidas el candado (Swagger: botón «Authorize») y sus respuestas 401/503. */
function secure<T extends Record<string, object>>(paths: T): T {
  for (const [path, item] of Object.entries(paths)) {
    if (!PROTECTED.test(path)) continue;
    for (const [method, operation] of Object.entries(item)) {
      if (method === "parameters") continue;
      const op = operation as { security?: unknown; responses: Record<string, unknown> };
      op.security = [{ bearerAuth: [] }];
      op.responses["401"] = { description: "Falta el token o no es válido", content: content("ApiError") };
      op.responses["503"] = { description: "Autenticación no configurada o no disponible", content: content("ApiError") };
    }
  }
  return paths;
}

export function buildOpenApi() {
  return {
    openapi: "3.1.0",
    info: { title: "Templates API", version: "0.1.0" },
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Access token de Cognito" },
      },
      schemas: Object.fromEntries(
        Object.entries(schemas).map(([k, s]) => [k, z.toJSONSchema(s, { io: k === "TemplateInput" || k.startsWith("Document") ? "input" : "output" })]),
      ),
    },
    paths: secure({
      "/api/health": {
        get: {
          tags: ["system"], summary: "Estado: base de datos y Chromium (sin arrancarlo)",
          responses: { "200": ok("HealthOut"), "503": { description: "BD no disponible", content: content("HealthOut") } },
        },
      },
      "/api/documents/render": {
        post: {
          tags: ["documents"], summary: "Vista previa de un borrador sin guardarlo (no exige los obligatorios)",
          requestBody: { required: true, content: content("DocumentRenderInput") },
          responses: { "200": ok("RenderOut"), "400": err, "413": err, "422": err, "429": err },
        },
      },
      "/api/documents/pdf": {
        post: {
          tags: ["documents"], summary: "Generar PDF de un borrador sin guardarlo",
          requestBody: { required: true, content: content("DocumentPdfInput") },
          responses: { "200": ok("PdfOut"), "400": err, "413": err, "422": err, "504": err },
        },
      },
      "/api/documents/extract": {
        post: {
          tags: ["documents"], summary: `Extraer el contenido (Markdown, texto y JSON) de un PDF en Base64 (máx. ${MAX_PDF_MB} MB); no guarda nada`,
          requestBody: { required: true, content: content("PdfExtractInput") },
          responses: { "200": ok("PdfExtractOut"), "400": err, "413": err, "422": err },
        },
      },
      "/api/templates": {
        get: { tags: ["templates"], summary: "Listar plantillas", responses: { "200": ok("TemplateList") } },
        post: {
          tags: ["templates"], summary: "Crear plantilla",
          requestBody: { required: true, content: content("TemplateInput") },
          responses: { "201": ok("TemplateOut"), "409": err, "422": err },
        },
      },
      "/api/templates/{id}": {
        parameters: [idParam],
        get: { tags: ["templates"], summary: "Obtener plantilla", responses: { "200": ok("TemplateOut"), "404": err } },
        put: {
          tags: ["templates"], summary: "Reemplazar plantilla",
          requestBody: { required: true, content: content("TemplateInput") },
          responses: { "200": ok("TemplateOut"), "404": err, "422": err },
        },
        delete: { tags: ["templates"], summary: "Eliminar plantilla", responses: { "204": { description: "Sin contenido" }, "404": err } },
      },
      "/api/templates/{id}/render": {
        parameters: [idParam],
        post: {
          tags: ["templates"], summary: "Vista previa: HTML con los datos (no exige los obligatorios)",
          requestBody: { required: true, content: content("RenderInput") },
          responses: { "200": ok("RenderOut"), "400": err, "404": err, "422": err },
        },
      },
      "/api/templates/{id}/pdf": {
        parameters: [idParam],
        post: {
          tags: ["templates"], summary: "Generar PDF (Base64) con los datos del formulario y, opcionalmente, extraer su contenido",
          requestBody: { required: true, content: content("PdfInput") },
          responses: { "200": ok("PdfOut"), "404": err, "413": err, "422": err, "504": err },
        },
      },
    }),
  };
}
