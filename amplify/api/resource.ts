/**
 * La API (../../api) en Lambda como imagen Docker, con Function URL. Postgres es externo (Neon):
 * sin VPC, NAT, RDS ni nada con coste fijo. Solo se incluye con DEPLOY_API=1 (ver backend.ts).
 */
import { fileURLToPath } from "node:url";
import { Duration, RemovalPolicy, type Stack } from "aws-cdk-lib";
import { Platform } from "aws-cdk-lib/aws-ecr-assets";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Architecture, DockerImageCode, DockerImageFunction, FunctionUrlAuthType, InvokeMode } from "aws-cdk-lib/aws-lambda";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";

type ApiProps = { userPoolId: string; userPoolClientId: string };

const DEFAULT_PARAMETER = "/creador-plantillas/database-url";

/** Orígenes de la web, sin barra final (el navegador nunca la manda en `Origin`). */
const corsOrigins = (value = "http://localhost:5173") =>
  value
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean)
    .join(",");

/** Devuelve la URL pública de la API (termina en "/"). */
export function defineApi(stack: Stack, { userPoolId, userPoolClientId }: ApiProps): string {
  // Solo el NOMBRE del parámetro: su valor (con la contraseña) lo lee la función al arrancar.
  const parameter = process.env.DATABASE_URL_PARAM?.trim() || DEFAULT_PARAMETER;
  if (!parameter.startsWith("/")) throw new Error("DATABASE_URL_PARAM debe empezar por /");

  const api = new DockerImageFunction(stack, "Function", {
    description: "API del generador de documentos (Next.js + Chromium)",
    code: DockerImageCode.fromImageAsset(fileURLToPath(new URL("../../api", import.meta.url)), {
      target: "lambda",
      platform: Platform.LINUX_AMD64,
    }),
    architecture: Architecture.X86_64,
    memorySize: 2048, // la CPU va con la memoria: Chromium arranca el doble de lento con la mitad
    timeout: Duration.seconds(60), // arranque en frío + 20 s de límite del PDF + extracción
    // Sin reservedConcurrentExecutions: las cuentas nuevas tienen un límite total bajo.
    logGroup: new LogGroup(stack, "Logs", {
      retention: RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY,
    }),
    environment: {
      DATABASE_URL_PARAM: parameter,
      COGNITO_USER_POOL_ID: userPoolId,
      COGNITO_CLIENT_ID: userPoolClientId,
      CORS_ORIGINS: corsOrigins(process.env.CORS_ORIGINS),
      AWS_LWA_INVOKE_MODE: "response_stream", // debe coincidir con `invokeMode` de la URL
    },
  });

  // Leer ESE parámetro y nada más. Con la clave por defecto (aws/ssm) no hace falta permiso de KMS.
  api.addToRolePolicy(
    new PolicyStatement({
      actions: ["ssm:GetParameter"],
      resources: [stack.formatArn({ service: "ssm", resource: "parameter", resourceName: parameter.slice(1) })],
    }),
  );

  // Pública: la propia API verifica el token de Cognito. Sin `cors` aquí: lo hace api/src/proxy.ts.
  // RESPONSE_STREAM: un PDF en Base64 puede pasar de los 6 MB de una respuesta normal.
  return api.addFunctionUrl({ authType: FunctionUrlAuthType.NONE, invokeMode: InvokeMode.RESPONSE_STREAM }).url;
}
