/**
 * La API (../../api) en Lambda como imagen Docker, con Function URL. Postgres es externo (Neon):
 * sin VPC, NAT, RDS ni nada con coste fijo. Solo se incluye con DEPLOY_API=1 (ver backend.ts).
 */
import { fileURLToPath } from "node:url";
import { CfnOutput, Duration, RemovalPolicy, type Stack } from "aws-cdk-lib";
import { Platform } from "aws-cdk-lib/aws-ecr-assets";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Architecture, DockerImageCode, DockerImageFunction, FunctionUrlAuthType, InvokeMode } from "aws-cdk-lib/aws-lambda";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { BlockPublicAccess, Bucket, BucketEncryption, type IBucket } from "aws-cdk-lib/aws-s3";

type ApiProps = { userPoolId: string; userPoolClientId: string };

const DEFAULT_PARAMETER = "/creador-plantillas/database-url";

/** Orígenes de la web, sin barra final (el navegador nunca la manda en `Origin`). */
const corsOrigins = (value = "http://localhost:5173") =>
  value
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean)
    .join(",");

/**
 * Bucket del HTML de las plantillas (fuera de la base de datos; Neon guarda solo `html_key`).
 *
 * ESTABILIDAD: las `html_key` apuntan a ESTE bucket por nombre. Si el stack se recrea y el bucket se
 * autogenera, aparece otro con otro nombre y todas las plantillas quedan huérfanas. Por eso:
 *  - `HTML_BUCKET_NAME` fija el nombre (único en todo S3: p. ej. `creador-plantillas-html-<cuenta>-<región>`).
 *    Con él, el bucket se crea con ese nombre la primera vez.
 *  - `HTML_BUCKET_EXISTING=1` (junto con el nombre) lo IMPORTA en vez de crearlo: úsalo si el bucket ya
 *    existe (el RETAIN lo deja vivo al borrar el stack, y crear otro con el mismo nombre fallaría) o para
 *    adoptar el bucket autogenerado actual (ver `HtmlBucketName` en las salidas del stack).
 *  - Sin `HTML_BUCKET_NAME` se autogenera (comportamiento anterior; solo para sandboxes desechables).
 * Siempre RETAIN (son datos de usuario), privado, solo SSL, cifrado S3. Un bucket importado conserva la
 * política que ya tenía (CDK no puede añadir `enforceSSL` a un bucket importado).
 */
function templatesBucket(stack: Stack): IBucket {
  const name = process.env.HTML_BUCKET_NAME?.trim() || undefined;
  if (process.env.HTML_BUCKET_EXISTING === "1") {
    if (!name) throw new Error("HTML_BUCKET_EXISTING=1 requiere HTML_BUCKET_NAME");
    return Bucket.fromBucketName(stack, "TemplatesHtml", name);
  }
  return new Bucket(stack, "TemplatesHtml", {
    bucketName: name,
    blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
    encryption: BucketEncryption.S3_MANAGED,
    enforceSSL: true,
    versioned: false,
    removalPolicy: RemovalPolicy.RETAIN,
  });
}

/** Devuelve la URL pública de la API (termina en "/"). */
export function defineApi(stack: Stack, { userPoolId, userPoolClientId }: ApiProps): string {
  // Solo el NOMBRE del parámetro: su valor (con la contraseña) lo lee la función al arrancar.
  const parameter = process.env.DATABASE_URL_PARAM?.trim() || DEFAULT_PARAMETER;
  if (!parameter.startsWith("/")) throw new Error("DATABASE_URL_PARAM debe empezar por /");

  const htmlBucket = templatesBucket(stack);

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
      HTML_BUCKET: htmlBucket.bucketName,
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

  // Solo get/put/delete de objetos bajo templates/ (grantReadWrite añadiría List y más). Sin ListBucket.
  api.addToRolePolicy(
    new PolicyStatement({
      actions: ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      resources: [htmlBucket.arnForObjects("templates/*")],
    }),
  );
  new CfnOutput(stack, "HtmlBucketName", { value: htmlBucket.bucketName });

  // Pública: la propia API verifica el token de Cognito. Sin `cors` aquí: lo hace api/src/proxy.ts.
  // RESPONSE_STREAM: un PDF en Base64 puede pasar de los 6 MB de una respuesta normal.
  return api.addFunctionUrl({ authType: FunctionUrlAuthType.NONE, invokeMode: InvokeMode.RESPONSE_STREAM }).url;
}
