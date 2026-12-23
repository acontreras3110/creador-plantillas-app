/**
 * Quién llama. Verifica el access token de Cognito (firma, emisor, caducidad, cliente y
 * `token_use`) y devuelve su `sub`, que es el dueño de las plantillas.
 * FALLA CERRADO: sin configuración no se atiende (503), salvo AUTH_DISABLED=1 explícito.
 * El token no se registra nunca.
 */
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { FetchError } from "aws-jwt-verify/error";
import { eq } from "drizzle-orm";
import { templates } from "@/db/schema";
import { HttpError } from "./http";
import { log } from "./logger";

// Se lee en cada llamada, no al importar: los tests cambian las variables.
const config = () => ({
  disabled: process.env.AUTH_DISABLED === "1",
  userPoolId: process.env.COGNITO_USER_POOL_ID?.trim(),
  clientId: process.env.COGNITO_CLIENT_ID?.trim(),
});

export function authMode(): "desactivada" | "cognito" | "sin_configurar" {
  const { disabled, userPoolId, clientId } = config();
  if (disabled) return "desactivada";
  return userPoolId && clientId ? "cognito" : "sin_configurar";
}

const createVerifier = (userPoolId: string, clientId: string) =>
  CognitoJwtVerifier.create({ userPoolId, clientId, tokenUse: "access" });

// Uno por configuración: guarda en caché las claves públicas (JWKS) del user pool.
let cached: { key: string; verifier: ReturnType<typeof createVerifier> } | undefined;

function getVerifier() {
  const { userPoolId, clientId } = config();
  const unavailable = () => new HttpError(503, "La autenticación no está configurada", "auth_sin_configurar");
  if (!userPoolId || !clientId) {
    log.error("auth.config", "Faltan COGNITO_USER_POOL_ID y COGNITO_CLIENT_ID (o AUTH_DISABLED=1 en desarrollo)");
    throw unavailable();
  }
  const key = `${userPoolId} ${clientId}`;
  if (cached?.key !== key) {
    try {
      cached = { key, verifier: createVerifier(userPoolId, clientId) };
    } catch (err) {
      log.error("auth.config", "COGNITO_USER_POOL_ID no es válido", { err });
      throw unavailable();
    }
  }
  return cached.verifier;
}

/**
 * `sub` del usuario, o `null` con AUTH_DISABLED=1 (sin filtro por dueño).
 * Se llama ANTES de leer el cuerpo: un anónimo no hace trabajar al servidor.
 */
export async function requireOwner(req: Request | undefined): Promise<string | null> {
  if (config().disabled) return null;
  const verifier = getVerifier();
  const token = /^Bearer +([^\s]+)$/i.exec(req?.headers.get("authorization") ?? "")?.[1];
  if (!token) throw new HttpError(401, "Inicia sesión para continuar", "sin_token");
  try {
    return (await verifier.verify(token)).sub;
  } catch (err) {
    // No poder descargar las claves de Cognito es un fallo NUESTRO, no un token malo.
    if (err instanceof FetchError) {
      log.error("auth.verify", "No se pudieron obtener las claves de Cognito", { err });
      throw new HttpError(503, "No se pudo comprobar la sesión: reintenta", "auth_no_disponible");
    }
    throw new HttpError(401, "La sesión no es válida o ha caducado", "token_invalido");
  }
}

/** Condición SQL «es mía». Sin usuario (AUTH_DISABLED) no filtra: `and()` ignora `undefined`. */
export const ownedBy = (owner: string | null) => (owner === null ? undefined : eq(templates.owner, owner));
