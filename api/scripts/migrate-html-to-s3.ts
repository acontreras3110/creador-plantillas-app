/**
 * Migra el HTML legado (columna `templates.html`) a S3. Idempotente: solo toca filas con
 * `html` y SIN `html_key`; tras migrar deja `html` = NULL, `html_key` y `data_mapping`.
 *
 *   DATABASE_URL=... HTML_BUCKET=... npx tsx scripts/migrate-html-to-s3.ts --dry-run
 *   DATABASE_URL=... HTML_BUCKET=... npx tsx scripts/migrate-html-to-s3.ts
 *
 * Mismas variables HTML_* que la API (ver api/.env.example). No imprime HTML. No cambia `updated_at`.
 */
import { Pool } from "pg";
import { poolConfig } from "../src/db/config";
import { getHtmlStore } from "../src/lib/htmlStore";
import { buildDataMapping } from "../src/lib/template";
import { newHtmlKey } from "../src/lib/templateHtml";

const dryRun = process.argv.includes("--dry-run");
if (process.argv.includes("--help")) {
  console.log("Uso: npx tsx scripts/migrate-html-to-s3.ts [--dry-run]  (requiere DATABASE_URL y HTML_BUCKET)");
  process.exit(0);
}
if (!process.env.DATABASE_URL) throw new Error("Falta DATABASE_URL");

// Misma configuración que la API (src/db): Neon exige TLS verificado, que `new Pool({ connectionString })` a secas no garantiza.
const pool = new Pool(poolConfig(process.env.DATABASE_URL, false));
const store = dryRun ? null : getHtmlStore(); // 503 si falta HTML_BUCKET
let migrated = 0;
let failed = 0;
let skipped = 0;

try {
  const { rows } = await pool.query<{ id: number; html: string }>(
    "SELECT id, html FROM templates WHERE html IS NOT NULL AND html_key IS NULL ORDER BY id",
  );
  console.log(`${rows.length} plantilla(s) por migrar${dryRun ? " (dry-run: no se escribe nada)" : ""}`);
  for (const { id, html } of rows) {
    try {
      const dataMapping = buildDataMapping(html); // lanza si el Handlebars es inválido
      if (!store) {
        console.log(`  #${id}: ${Buffer.byteLength(html)} bytes`);
        continue;
      }
      const key = newHtmlKey();
      await store.put(key, html);
      const res = await pool.query(
        // `AND html = $4`: si la API antigua modificó el HTML tras leerlo, no se pisa con la copia vieja.
        "UPDATE templates SET html_key = $1, data_mapping = $2::jsonb, html = NULL WHERE id = $3 AND html_key IS NULL AND html = $4",
        [key, JSON.stringify(dataMapping), id, html],
      );
      if (res.rowCount === 0) {
        await store.delete(key); // otra escritura se adelantó: no dejar huérfano
        skipped++;
        console.warn(`  #${id}: SALTADA (cambió mientras se migraba; vuelve a ejecutar el script)`);
        continue;
      }
      migrated++;
      console.log(`  #${id}: migrada`);
    } catch (e) {
      failed++;
      console.error(`  #${id}: ERROR ${e instanceof Error ? e.name : "desconocido"}`); // sin mensaje: puede citar el HTML
    }
  }
  console.log(`Listo: ${migrated} migrada(s), ${skipped} saltada(s), ${failed} con error`);
if (skipped) console.warn("Hay filas saltadas: vuelve a ejecutar el script para migrarlas.");
} finally {
  await pool.end();
}
process.exit(failed ? 1 : 0);
