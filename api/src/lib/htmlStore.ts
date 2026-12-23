import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { HttpError } from "./http";
import { log } from "./logger";

/**
 * Almacén del HTML de las plantillas (fuera de Postgres). Claves `templates/{uuid}.html`.
 * Implementaciones: S3 (producción y S3Mock local, compatible con S3) y memoria (tests).
 * Falla cerrado: sin `HTML_BUCKET` no hay respaldo silencioso en la BD, es un 503.
 * El HTML nunca se registra en logs.
 */
export interface HtmlStore {
  get(key: string): Promise<string>;
  put(key: string, html: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** NoSuchKey, o 403/AccessDenied (sin ListBucket, S3 responde así a una clave que no existe). */
function isMissing(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  const status = e?.$metadata?.httpStatusCode;
  return e?.name === "NoSuchKey" || e?.name === "AccessDenied" || status === 404 || status === 403;
}

export class S3HtmlStore implements HtmlStore {
  constructor(
    private readonly client: Pick<S3Client, "send">,
    private readonly bucket: string,
  ) {}

  async get(key: string) {
    let out;
    try {
      out = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (err) {
      if (isMissing(err)) {
        // La Lambda no tiene s3:ListBucket: una clave inexistente da 403 AccessDenied, no NoSuchKey.
        log.error("htmlStore.get", "Objeto de plantilla no encontrado en el almacén", { key, err });
        throw new HttpError(500, "El contenido de la plantilla no está disponible", "html_no_encontrado");
      }
      throw err;
    }
    if (!out.Body) throw new Error("Objeto sin cuerpo");
    return out.Body.transformToString("utf-8");
  }

  async put(key: string, html: string) {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: html, ContentType: "text/html; charset=utf-8" }),
    );
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

/** Solo para tests. */
export class MemoryHtmlStore implements HtmlStore {
  readonly objects = new Map<string, string>();
  async get(key: string) {
    const html = this.objects.get(key);
    if (html === undefined) throw new Error("NoSuchKey");
    return html;
  }
  async put(key: string, html: string) {
    this.objects.set(key, html);
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
}

/**
 * Cliente S3 desde el entorno. En Lambda, sin claves: credenciales del rol. En local, S3Mock con
 * `HTML_S3_ENDPOINT` + claves (y path-style, necesario con endpoint propio: sin DNS por bucket).
 */
/** Región del cliente: HTML_S3_REGION (S3Mock) y, en Lambda, AWS_REGION (la del stack); si no, us-east-1. */
export function s3Region(env: Record<string, string | undefined> = process.env): string {
  return env.HTML_S3_REGION?.trim() || env.AWS_REGION?.trim() || "us-east-1";
}

function createS3Store(): HtmlStore | null {
  const bucket = process.env.HTML_BUCKET?.trim();
  if (!bucket) return null;
  const endpoint = process.env.HTML_S3_ENDPOINT?.trim();
  const accessKeyId = process.env.HTML_S3_ACCESS_KEY?.trim();
  const secretAccessKey = process.env.HTML_S3_SECRET_KEY?.trim();
  const client = new S3Client({
    region: s3Region(),
    ...(endpoint && { endpoint, forcePathStyle: true }),
    ...(accessKeyId && secretAccessKey && { credentials: { accessKeyId, secretAccessKey } }),
  });
  return new S3HtmlStore(client, bucket);
}

let override: HtmlStore | null = null;
let cached: HtmlStore | null = null;

/** Sustituye el almacén (tests). `null` vuelve al de S3. */
export function setHtmlStore(store: HtmlStore | null) {
  override = store;
}

export function getHtmlStore(): HtmlStore {
  if (override) return override;
  cached ??= createS3Store();
  if (!cached) {
    throw new HttpError(503, "Almacenamiento no configurado", "almacenamiento_no_configurado");
  }
  return cached;
}
