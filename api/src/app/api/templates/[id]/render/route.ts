import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { templates } from "@/db/schema";
import { ownedBy, requireOwner } from "@/lib/auth";
import { body, handler, HttpError, json, parseId } from "@/lib/http";
import { RenderInput, renderTemplate } from "@/lib/render";
import { loadHtml } from "@/lib/templateHtml";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/templates/{id}/render  { data } -> { html }  (vista previa: sin Chromium) */
// DEBUG si va bien: es muy frecuente (una por pausa al escribir).
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const owner = await requireOwner(req);
  const id = parseId((await params).id);
  const { data } = await body(req, RenderInput);
  const t = await db.query.templates.findFirst({ where: and(eq(templates.id, id), ownedBy(owner)) });
  if (!t) throw new HttpError(404, "Plantilla no encontrada", "plantilla_no_encontrada");

  return json({ html: renderTemplate({ ...t, html: await loadHtml(t) }, data, { requireAll: false }) });
}, { okLevel: "debug" });
