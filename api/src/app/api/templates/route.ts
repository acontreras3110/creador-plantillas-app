import { desc } from "drizzle-orm";
import { db } from "@/db";
import { templates } from "@/db/schema";
import { ownedBy, requireOwner } from "@/lib/auth";
import { body, handler, json } from "@/lib/http";
import { getHtmlStore } from "@/lib/htmlStore";
import { assertTemplateQuota } from "@/lib/limits";
import { log } from "@/lib/logger";
import { TemplateInput } from "@/lib/schemas";
import { buildDataMapping, prepareTemplate, toTemplateResponse } from "@/lib/template";
import { discardNewHtml, newHtmlKey } from "@/lib/templateHtml";

export const dynamic = "force-dynamic";

/**
 * Listado SIN `html` y SIN leer S3: `dataMapping` sale de la columna guardada. Solo las filas
 * legadas (data_mapping null, html aún en la BD) lo calculan del html.
 */
export const GET = handler(async (req?: Request) => {
  const owner = await requireOwner(req);
  const items = await db
    .select({
      id: templates.id,
      name: templates.name,
      folder: templates.folder,
      html: templates.html,
      dataMapping: templates.dataMapping,
      variables: templates.variables,
      createdAt: templates.createdAt,
      updatedAt: templates.updatedAt,
    })
    .from(templates)
    .where(ownedBy(owner))
    .orderBy(desc(templates.updatedAt), desc(templates.id));
  return json({
    items: items.map(({ html, dataMapping, ...rest }) => ({
      ...rest,
      dataMapping: dataMapping ?? buildDataMapping(html ?? ""),
    })),
  });
});

export const POST = handler(async (req: Request) => {
  const owner = await requireOwner(req); // antes de leer el cuerpo
  const { name, folder, html, variables } = await body(req, TemplateInput);
  const prepared = prepareTemplate(html, variables);
  await assertTemplateQuota(owner, db);
  // S3 primero: si la BD falla se borra el objeto; al revés quedaría una fila sin contenido.
  const store = getHtmlStore();
  const htmlKey = newHtmlKey();
  await store.put(htmlKey, prepared.html);
  try {
    const [t] = await db
      .insert(templates)
      .values({
        name,
        folder,
        variables: prepared.variables,
        html: null,
        htmlKey,
        dataMapping: buildDataMapping(prepared.html),
        owner,
      })
      .returning();
    log.info("templates.create", "Plantilla creada", { id: t!.id });
    return json(toTemplateResponse(t!, prepared.html), 201);
  } catch (e) {
    await discardNewHtml(htmlKey, "falló la BD al crear");
    throw e;
  }
});
