import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { log } from "@/lib/logger";

/**
 * CORS no impide que una petición «simple» (p. ej. POST con text/plain) LLEGUE y se ejecute: solo
 * impide leer la respuesta. Por eso lo que escribe o hace trabajo se rechaza aquí:
 *  - Origin presente y no permitido -> 403 (curl y Postman no mandan Origin: pasan);
 *  - cuerpo que no sea application/json -> 415 (con JSON el navegador está obligado al preflight).
 */
function rejection(req: NextRequest, foreign: boolean) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return null;
  if (foreign) return { status: 403, detail: "Origen no permitido" };
  const type = req.headers.get("content-type") ?? "";
  if (req.method !== "DELETE" && !/^application\/json\s*(;|$)/i.test(type))
    return { status: 415, detail: "El cuerpo debe ser application/json" };
  return null;
}

/** CORS: permite que el front (Vite, :5173) llame a la API (:3000). */
export function proxy(req: NextRequest) {
  const origin = req.headers.get("origin");
  const allowed = origin && env.corsOrigins.includes(origin) ? origin : null;
  // El navegador también manda Origin en peticiones del MISMO origen (Swagger UI): no es un rechazo.
  const foreign = !!origin && !allowed && URL.parse(origin)?.host !== req.headers.get("host");
  if (foreign) {
    log.warn("proxy.cors", "Origen rechazado por CORS", { origin, method: req.method, path: req.nextUrl.pathname });
  }
  const cors: Record<string, string> = allowed
    ? {
        "Access-Control-Allow-Origin": allowed,
        "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        // Sin esto, el front no puede leer la cabecera con el id de la petición.
        "Access-Control-Expose-Headers": "X-Request-Id",
        Vary: "Origin",
      }
    : {};

  if (req.method === "OPTIONS") return new NextResponse(null, { status: 204, headers: cors });

  const rejected = rejection(req, foreign);
  if (rejected) {
    const { status, detail } = rejected;
    log.warn("proxy.guard", "Petición rechazada", { status, method: req.method, path: req.nextUrl.pathname });
    return NextResponse.json({ detail }, { status, headers: cors });
  }

  const res = NextResponse.next();
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
}

export const config = { matcher: "/api/:path*" };
