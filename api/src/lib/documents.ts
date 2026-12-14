/**
 * Borradores que llegan en la propia petición (no están en la base). Son entrada NO confiable:
 * pasan por lo mismo que al crear una plantilla (zod -> saneado -> Handlebars y variables)
 * ANTES de compilar. Nada de su contenido va al log.
 */
import { PdfInput, RenderInput } from "./render";
import { TemplateInput } from "./schemas";
import { prepareTemplate } from "./template";

const { name, html, variables } = TemplateInput.shape;
export const DocumentRenderInput = RenderInput.extend({ name, html, variables });
export const DocumentPdfInput = PdfInput.extend({ name, html, variables });

type Draft = { name: string; html: string; variables: Parameters<typeof prepareTemplate>[1] };

/** Saneado y validado, con la misma forma que una plantilla guardada. */
export function prepareDocument(draft: Draft) {
  return { name: draft.name, ...prepareTemplate(draft.html, draft.variables, { saving: false }) };
}
