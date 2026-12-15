import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { templates } from "@/db/schema";
import { ownedBy, requireOwner } from "@/lib/auth";
import { body, handler, HttpError, json, noContent, parseId } from "@/lib/http";
import { log } from "@/lib/logger";
import { TemplateInput } from "@/lib/schemas";
import { prepareTemplate, withDataMapping } from "@/lib/template";

type Ctx = { params: Promise<{ id: string }> };
// La de otro usuario responde igual que una que no existe: no se revela que está ahí.
const notFound = () => new HttpError(404, "Plantilla no encontrada", "plantilla_no_encontrada");
const mine = (id: number, owner: string | null) => and(eq(templates.id, id), ownedBy(owner));

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const owner = await requireOwner(req);
  const id = parseId((await params).id);
  const t = await db.query.templates.findFirst({ where: mine(id, owner) });
  if (!t) throw notFound();
  return json(withDataMapping(t));
});

/** PUT = reemplazo completo: html y variables siempre viajan juntos (deben ser coherentes). */
export const PUT = handler(async (req: Request, { params }: Ctx) => {
  const owner = await requireOwner(req);
  const id = parseId((await params).id);
  const { name, folder, html, variables } = await body(req, TemplateInput);
  const prepared = prepareTemplate(html, variables);
  const [t] = await db.update(templates).set({ name, folder, ...prepared }).where(mine(id, owner)).returning();
  if (!t) throw notFound();
  log.info("templates.update", "Plantilla actualizada", { id });
  return json(withDataMapping(t));
});

export const DELETE = handler(async (req: Request, { params }: Ctx) => {
  const owner = await requireOwner(req);
  const id = parseId((await params).id);
  const deleted = await db.delete(templates).where(mine(id, owner)).returning({ id: templates.id });
  if (!deleted.length) throw notFound();
  log.info("templates.delete", "Plantilla borrada", { id });
  return noContent();
});
