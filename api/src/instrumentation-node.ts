import { authMode } from "@/lib/auth";
import { env } from "@/lib/env";
import { checkDb } from "@/lib/health";
import { currentLevel, log } from "@/lib/logger";

const g = globalThis as unknown as { processObserved?: boolean };

/** Destino de la BD sin usuario, contraseña ni parámetros. */
export function describeDatabase(connection: string | undefined): string {
  if (!connection) return "por_defecto";
  const url = URL.parse(connection);
  return url ? `${url.host}${url.pathname}` : "no_interpretable";
}

/** Solo OBSERVA: nada de esto cambia cuándo ni cómo termina el proceso. */
function observeProcess() {
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.prependOnceListener(signal, () => {
      log.info("process.signal", "Apagando", { signal });
      // Si no hay nadie más escuchando, escuchar habría anulado el cierre por defecto: reenviarla.
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
    });
  }
  process.on("exit", (code) => log.info("process.exit", "Proceso terminado", { code }));

  // "Monitor": ve la excepción sin manejarla (el proceso cae o no igual que antes).
  process.on("uncaughtExceptionMonitor", (err, origin) => {
    // Next la emite cuando el cliente corta a medias: no es un fallo del servidor.
    const aborted = err.message === "aborted" && (err as NodeJS.ErrnoException).code === "ECONNRESET";
    if (aborted) log.warn("process.uncaughtException", "Conexión cortada por el cliente", { err });
    else log.fatal("process.uncaughtException", "Excepción no capturada", { origin, err });
  });

  process.on("unhandledRejection", (reason) => {
    log.fatal("process.unhandledRejection", "Promesa rechazada sin manejar", { err: reason });
    // Si somos el único listener, relanzar para conservar el comportamiento por defecto de Node.
    if (process.listenerCount("unhandledRejection") === 1) throw reason;
  });
}

export function start() {
  if (g.processObserved) return;
  g.processObserved = true;
  observeProcess();

  log.info("server.start", "Arrancando API", {
    node: process.version,
    env: process.env.NODE_ENV,
    logLevel: currentLevel(),
    logFile: Boolean(process.env.LOG_FILE),
    cors: env.corsOrigins.join(","),
    auth: authMode(),
    db: describeDatabase(process.env.DATABASE_URL),
  });
  if (authMode() === "desactivada") {
    log.warn("auth.config", "AUTH_DISABLED=1: la API atiende sin identificar a nadie (solo para desarrollo)");
  } else if (authMode() === "sin_configurar") {
    log.error("auth.config", "Faltan COGNITO_USER_POOL_ID y COGNITO_CLIENT_ID: las rutas protegidas responden 503");
  }
  // Sin await: el servidor no espera a la BD para empezar a escuchar.
  const begin = Date.now();
  void checkDb(5000).then((ok) => {
    if (ok) log.info("db.check", "Conexión a la BD correcta", { ms: Date.now() - begin });
  });
}
