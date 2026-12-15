import type { PoolConfig } from "pg";

/** pg ya trata estos modos como `verify-full`, pero avisa de que cambiará: se deja explícito. */
const LOOSE_SSL = new Set(["prefer", "require", "verify-ca"]);

/** Neon siempre exige TLS y su certificado es público: se verifica del todo. */
function withSsl(connectionString: string): string {
  const url = URL.parse(connectionString);
  if (!url || url.searchParams.has("uselibpqcompat")) return connectionString;
  const mode = url.searchParams.get("sslmode");
  const neon = url.hostname.endsWith(".neon.tech");
  if (mode ? !LOOSE_SSL.has(mode) : !neon) return connectionString;
  url.searchParams.set("sslmode", "verify-full");
  return url.toString();
}

/**
 * En Lambda cada instancia atiende UNA petición: bastan 2 conexiones. Se sueltan pronto porque la
 * instancia se congela entre invocaciones y Neon corta las conexiones al suspenderse.
 */
export function poolConfig(connectionString: string, lambda: boolean): PoolConfig {
  return {
    connectionString: withSsl(connectionString),
    ...(lambda && { max: 2, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 10_000, keepAlive: true }),
  };
}
