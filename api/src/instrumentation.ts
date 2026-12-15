import type { Instrumentation } from "next";

/** Next llama a `register` UNA vez al arrancar el servidor. El código Node va aparte (no Edge). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Antes de nada: `db/` lee DATABASE_URL al importarse (Next espera a `register` para cargar rutas).
    const { loadDatabaseUrlOrExit } = await import("./lib/secrets");
    await loadDatabaseUrlOrExit();
    const { start } = await import("./instrumentation-node");
    start();
  }
}

/** Errores que Next captura fuera de nuestro `handler` (p. ej. en el proxy). */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { log } = await import("@/lib/logger");
    log.error("next.onRequestError", "Error capturado por Next", {
      method: request.method,
      path: request.path.split("?")[0],
      tipo: context.routeType,
      err,
    });
  }
};
