import { defineBackend } from "@aws-amplify/backend";
import { defineApi } from "./api/resource";
import { auth } from "./auth/resource";
import { storage } from "./storage/resource";

const backend = defineBackend({ auth, storage });

// Registro cerrado: la app es pública y cada cuenta consume créditos. Solo se crean usuarios desde AWS.
backend.auth.resources.cfnResources.cfnUserPool.adminCreateUserConfig = { allowAdminCreateUserOnly: true };

// Desactivada por defecto: un `ampx sandbox` normal no la crea (y si ya existe, la BORRA).
if (process.env.DEPLOY_API === "1") {
  const { userPool, userPoolClient } = backend.auth.resources;
  const apiUrl = defineApi(backend.createStack("api"), {
    userPoolId: userPool.userPoolId,
    userPoolClientId: userPoolClient.userPoolClientId,
  });
  backend.addOutput({ custom: { apiUrl } }); // en amplify_outputs.json: custom.apiUrl
}
