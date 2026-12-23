import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { templates } from "@/db/schema";
import { ownedBy, requireOwner } from "@/lib/auth";
import { body, handler, HttpError, json, noContent, parseId } from "@/lib/http";
import { getHtmlStore } from "@/lib/htmlStore";
import { log } from "@/lib/logger";
import { TemplateInput } from "@/lib/schemas";
import { buildDataMapping, prepareTemplate, toTemplateResponse } from "@/lib/template";
import { discardHtml, discardNewHtml, loadHtml, newHtmlKey } from "@/lib/templateHtml";

type Ctx = { params: Promise<{ id: string }> };
// La de otro usuario responde igual que una que no existe: no se revela que está ahí.
const notFound = () => new HttpError(404, "Plantilla no encontrada", "plantilla_no_encontrada");
const mine = (id: number, owner: string | null) => and(eq(templates.id, id), ownedBy(owner));

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const owner = await requireOwner(req);
  const id = parseId((await params).id);
  const t = await db.query.templates.findFirst({ where: mine(id, owner) });
  if (!t) throw notFound();
  return json(toTemplateResponse(t, await loadHtml(t)));
});

/** PUT = reemplazo completo: html y variables siempre viajan juntos (deben ser coherentes). */
export const PUT = handler(async (req: Request, { params }: Ctx) => {
  const owner = await requireOwner(req);
  const id = parseId((await params).id);
  const { name, folder, html, variables } = await body(req, TemplateInput);
  const prepared = prepareTemplate(html, variables);
  // Existencia y clave vieja ANTES de subir: una plantilla ajena o inexistente no deja objetos.
  const current = await db.query.templates.findFirst({ columns: { htmlKey: true }, where: mine(id, owner) });
  if (!current) throw notFound();

  const store = getHtmlStore();
  const htmlKey = newHtmlKey();
  await store.put(htmlKey, prepared.html);
  let t;
  try {
    [t] = await db
      .update(templates)
      .set({
        name,
        folder,
        variables: prepared.variables,
        html: null, // si era legada, el HTML ya no vive en la BD
        htmlKey,
        dataMapping: buildDataMapping(prepared.html),
      })
      .where(mine(id, owner))
      .returning();
  } catch (e) {
    await discardNewHtml(htmlKey, "falló la BD al actualizar");
    throw e;
  }
  if (!t) {
    await discardHtml(htmlKey, "la plantilla se borró durante la actualización");
    throw notFound();
  }
  await discardHtml(current.htmlKey, "objeto reemplazado");
  log.info("templates.update", "Plantilla actualizada", { id });
  return json(toTemplateResponse(t, prepared.html));
});

export const DELETE = handler(async (req: Request, { params }: Ctx) => {
  const owner = await requireOwner(req);
  const id = parseId((await params).id);
  const deleted = await db.delete(templates).where(mine(id, owner)).returning({ id: templates.id, htmlKey: templates.htmlKey });
  if (!deleted.length) throw notFound();
  await discardHtml(deleted[0]!.htmlKey, "plantilla borrada");
  log.info("templates.delete", "Plantilla borrada", { id });
  return noContent();
});
