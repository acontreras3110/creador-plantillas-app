import { count, eq } from "drizzle-orm";
import type { DB } from "@/db";
import { templates } from "@/db/schema";
import { HttpError } from "./http";

/** Plantillas que puede tener cada usuario. Tope BLANDO: contar e insertar no son atómicos, dos POST simultáneos pueden pasarse de 1-2. */
export const MAX_TEMPLATES_PER_USER = 200;

/**
 * 409 si `owner` ya tiene el máximo de plantillas. Sin dueño (AUTH_DISABLED) no se aplica.
 * Llamar ANTES de insertar.
 */
export async function assertTemplateQuota(owner: string | null, database: DB) {
  if (owner === null) return;
  const [row] = await database.select({ total: count() }).from(templates).where(eq(templates.owner, owner));
  if ((row?.total ?? 0) >= MAX_TEMPLATES_PER_USER) {
    throw new HttpError(
      409,
      `Alcanzaste el máximo de ${MAX_TEMPLATES_PER_USER} plantillas. Elimina alguna para crear otra.`,
      "limite_plantillas",
    );
  }
}
