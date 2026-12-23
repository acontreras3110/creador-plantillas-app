import { eq } from "drizzle-orm";
import { db, type DB } from "@/db";
import { templates, type Template } from "@/db/schema";
import { getHtmlStore } from "./htmlStore";
import { log } from "./logger";

/** Clave nueva en cada escritura: el objeto viejo sigue válido hasta que la BD apunta al nuevo. */
export const newHtmlKey = () => `templates/${crypto.randomUUID()}.html`;

/**
 * ÚNICO punto de lectura del HTML de una plantilla: S3 si tiene `htmlKey`; si no, fila legada
 * (HTML todavía en la BD). Las legadas no necesitan que el almacén esté configurado.
 */
export async function loadHtml(row: Pick<Template, "html" | "htmlKey">): Promise<string> {
  if (row.htmlKey) return getHtmlStore().get(row.htmlKey);
  if (row.html === null) throw new Error("Plantilla sin contenido (ni html ni html_key)");
  return row.html;
}

/** Borra un objeto sin romper la petición: un huérfano cuesta centavos, un 500 tras guardar confunde. */
export async function discardHtml(key: string | null | undefined, motivo: string) {
  if (!key) return;
  try {
    await getHtmlStore().delete(key);
  } catch (err) {
    log.error("templates.html.discard", `No se pudo borrar el objeto (${motivo}); queda huérfano`, { key, err });
  }
}

/**
 * Tras un error del INSERT/UPDATE: Postgres pudo haber confirmado antes de que se perdiera la respuesta
 * (timeout, conexión cortada). Borrar entonces el objeto dejaría una fila sin contenido (peor que un
 * huérfano). Se relee la fila: si ya apunta al objeto nuevo NO se borra; ante la duda (la relectura
 * también falla) tampoco: un huérfano cuesta centavos, una plantilla sin HTML son datos perdidos.
 */
export async function discardNewHtml(key: string, motivo: string, database: DB = db) {
  try {
    const [row] = await database.select({ id: templates.id }).from(templates).where(eq(templates.htmlKey, key)).limit(1);
    if (row) {
      log.warn("templates.html.discard", `La BD sí confirmó (${motivo}); no se borra el objeto nuevo`, { key });
      return;
    }
  } catch (err) {
    log.warn("templates.html.discard", `No se pudo comprobar la fila (${motivo}); el objeto queda por si acaso`, { key, err });
    return;
  }
  await discardHtml(key, motivo);
}
