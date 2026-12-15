import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { log, newRequestId, withRequestId } from "./logger";

export class HttpError extends Error {
  /**
   * `message` va al cliente (puede citar datos suyos); `reason` va al LOG: un código fijo, sin
   * datos del usuario. Es obligatorio para que ningún error nuevo se registre con su mensaje.
   */
  constructor(public status: number, message: string, public reason: string, public extra?: unknown) {
    super(message);
  }
}

export const json = <T>(body: T, status = 200) => NextResponse.json(body, { status });
export const noContent = () => new NextResponse(null, { status: 204 });

/** Parsea y valida; lanza 422 con el detalle de zod. */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const flat = z.flattenError(r.error);
    // Solo los campos de primer nivel del esquema (name, html...): ni valores ni mensajes.
    const fields = Object.keys(flat.fieldErrors).join(",") || "cuerpo";
    throw new HttpError(422, "Datos inválidos", `validacion:${fields}`, flat);
  }
  return r.data;
}

/**
 * Tope del cuerpo. Coincide con lo que Next guarda cuando hay `proxy` (10 MB): más allá lo
 * recorta, así que se rechaza con un mensaje claro. Caben 3 MB de HTML con acentos y escapes.
 */
export const MAX_BODY_BYTES = 10 * 1024 * 1024;

/** El cuerpo como texto, contando bytes: `content-length` puede faltar o mentir. */
async function readBody(req: Request): Promise<string> {
  const tooBig = () => new HttpError(413, "La petición es demasiado grande (máx. 10 MB)", "cuerpo_grande");
  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) throw tooBig();
  const reader = req.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) throw tooBig();
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export async function body<S extends z.ZodType>(req: Request, schema: S): Promise<z.output<S>> {
  const text = await readBody(req);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new HttpError(400, "JSON inválido", "json_invalido");
  }
  return parse(schema, raw);
}

export function query<S extends z.ZodType>(req: Request, schema: S): z.output<S> {
  return parse(schema, Object.fromEntries(new URL(req.url).searchParams));
}

export function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(404, "No encontrado", "id_invalido");
  return n;
}

/**
 * Envuelve un handler:
 *  - traduce errores a { detail } con el status correcto;
 *  - asigna un id de petición (cabecera X-Request-Id y [req=...] en todos sus logs);
 *  - registra UNA línea por petición: método, ruta, estado y duración.
 * `okLevel: "debug"` para rutas muy frecuentes (health, vista previa).
 */
export function handler<Args extends unknown[]>(
  fn: (...args: Args) => Promise<Response>,
  { okLevel = "info" }: { okLevel?: "debug" | "info" } = {},
) {
  return (...args: Args): Promise<Response> => {
    const req = args[0] instanceof Request ? args[0] : undefined;
    const requestId = newRequestId();
    return withRequestId(requestId, async () => {
      const start = Date.now();
      let res: Response;
      let reason: string | undefined;
      let unexpected: unknown;
      try {
        res = await fn(...args);
      } catch (e) {
        if (e instanceof HttpError) {
          reason = e.reason;
          res = NextResponse.json({ detail: e.message, errors: e.extra }, { status: e.status });
        } else if (e instanceof ZodError) {
          reason = "validacion";
          res = NextResponse.json({ detail: "Datos inválidos" }, { status: 422 });
        } else {
          unexpected = e;
          res = NextResponse.json({ detail: "Error interno" }, { status: 500 });
        }
      }
      res.headers.set("X-Request-Id", requestId);
      if (res.status === 401) res.headers.set("WWW-Authenticate", "Bearer");

      const { status } = res;
      const [level, message] =
        status >= 500
          ? (["error", "Petición con error"] as const)
          : status === 499
            ? (["info", "Petición cancelada por el cliente"] as const)
            : status >= 400
              ? (["warn", "Petición rechazada"] as const)
              : ([okLevel, "Petición atendida"] as const);
      log[level]("http.request", message, {
        method: req?.method,
        path: req && new URL(req.url).pathname, // sin query string
        status,
        ms: Date.now() - start,
        motivo: reason,
        err: unexpected,
      });
      return res;
    });
  };
}
