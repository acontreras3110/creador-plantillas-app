import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { templates } from "@/db/schema";
import { ownedBy, requireOwner } from "@/lib/auth";
import { body, handler, HttpError, parseId } from "@/lib/http";
import { pdfResponse } from "@/lib/pdfResponse";
import { PdfInput } from "@/lib/render";
import { loadHtml } from "@/lib/templateHtml";

export const dynamic = "force-dynamic";
export const runtime = "nodejs"; // Playwright necesita Node (no Edge)

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/templates/{id}/pdf  { data, formats? } -> ver `pdfResponse`. */
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const owner = await requireOwner(req);
  const id = parseId((await params).id);
  const { data, formats } = await body(req, PdfInput);
  const t = await db.query.templates.findFirst({ where: and(eq(templates.id, id), ownedBy(owner)) });
  if (!t) throw new HttpError(404, "Plantilla no encontrada", "plantilla_no_encontrada");

  return pdfResponse({ ...t, html: await loadHtml(t) }, { data, formats, signal: req.signal, templateId: id });
});
