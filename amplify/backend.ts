import { defineBackend } from "@aws-amplify/backend";
import { defineApi } from "./api/resource";
import { auth } from "./auth/resource";
import { storage } from "./storage/resource";

const backend = defineBackend({ auth, storage });

// Registro cerrado: la app es pública y cada cuenta consume créditos. Solo se crean usuarios desde AWS.
backend.auth.resources.cfnResources.cfnUserPool.adminCreateUserConfig = { allowAdminCreateUserOnly: true };

// Los PDF se pueden regenerar desde la plantilla: se borran a los 90 días para acotar el costo de S3 y
// la retención de datos personales. Las subidas multipart abandonadas ocupan espacio sin verse: 7 días.
const PDF_RETENTION_DAYS = 90;
const ABORT_INCOMPLETE_UPLOAD_DAYS = 7;

backend.storage.resources.cfnResources.cfnBucket.lifecycleConfiguration = {
  rules: [
    { id: "expirar-pdfs", status: "Enabled", prefix: "pdfs/", expirationInDays: PDF_RETENTION_DAYS },
    {
      id: "abortar-multipart-incompleto",
      status: "Enabled",
      abortIncompleteMultipartUpload: { daysAfterInitiation: ABORT_INCOMPLETE_UPLOAD_DAYS },
    },
  ],
};

// OJO: el bucket del HTML de las plantillas se crea DENTRO de esta API. Si el stack se recrea sin fijar
// HTML_BUCKET_NAME (y HTML_BUCKET_EXISTING=1 si ya existe), nace otro bucket y las html_key de Neon quedan
// huérfanas. Ver templatesBucket() en api/resource.ts.
// Desactivada por defecto: un `ampx sandbox` normal no la crea (y si ya existe, la BORRA).
if (process.env.DEPLOY_API === "1") {
  const { userPool, userPoolClient } = backend.auth.resources;
  const apiUrl = defineApi(backend.createStack("api"), {
    userPoolId: userPool.userPoolId,
    userPoolClientId: userPoolClient.userPoolClientId,
  });
  backend.addOutput({ custom: { apiUrl } }); // en amplify_outputs.json: custom.apiUrl
}
