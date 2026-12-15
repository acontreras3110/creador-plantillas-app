import { index, integer, jsonb, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Comodín de la plantilla: `{{key}}` en el documento. Sin tipo: el valor que llegue se
 * inserta tal cual (como texto escapado). `required` decide si el formulario lo exige.
 */
export type TemplateVariable = { key: string; label: string; required: boolean };

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const templates = pgTable("templates", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: varchar({ length: 150 }).notNull(),
  // Sección por niveles: "poliza/renovacion/cliente 1" ("" = sin sección). El árbol se deriva de aquí.
  folder: varchar({ length: 300 }).notNull().default(""),
  // Documento HTML completo (CSS + Handlebars), YA saneado (sin script/on*/link).
  // Los comodines son expresiones Handlebars: {{clave}}, {{#each lista}}...
  html: text().notNull(),
  // Solo las variables que de verdad aparecen en `html`, en orden de definición.
  variables: jsonb().$type<TemplateVariable[]>().notNull().default([]),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
  // Dueño: `sub` de Cognito. null = creada sin autenticación (AUTH_DISABLED o antes del login).
  // Nunca sale en las respuestas.
  owner: text(),
}, (t) => [index("templates_owner_idx").on(t.owner)]);

export type Template = typeof templates.$inferSelect;
