/**
 * Solo para la nube (Lambda): `DATABASE_URL` no viaja en la plantilla de CloudFormation. La función
 * recibe el NOMBRE de un parámetro SecureString de SSM y lo lee al arrancar. Sin
 * `DATABASE_URL_PARAM` (local, Docker, tests) no hace nada.
 */
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { log } from "./logger";

export async function loadDatabaseUrl(client?: Pick<SSMClient, "send">): Promise<void> {
  const name = process.env.DATABASE_URL_PARAM?.trim();
  if (!name || process.env.DATABASE_URL) return;
  // Plazo corto: el arranque de Lambda dispone de 10 s en total.
  const ssm = client ?? new SSMClient({ maxAttempts: 2 });
  const { Parameter } = await ssm.send(new GetParameterCommand({ Name: name, WithDecryption: true }), {
    abortSignal: AbortSignal.timeout(5_000),
  });
  const value = Parameter?.Value?.trim();
  if (!value) throw Object.assign(new Error(), { name: "EmptyParameterError" });
  process.env.DATABASE_URL = value;
}

/** Sin la cadena de conexión no se puede atender: se termina y Lambda reintenta en la siguiente. */
export async function loadDatabaseUrlOrExit(): Promise<void> {
  try {
    await loadDatabaseUrl();
  } catch (err) {
    log.fatal("secrets.load", "No se pudo leer el parámetro SSM con la cadena de conexión", { err });
    process.exit(1);
  }
}
