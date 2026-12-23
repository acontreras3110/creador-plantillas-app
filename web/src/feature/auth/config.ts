// Configuración de Amplify (login con Cognito y S3 para «Mis PDF»), desde variables de Vite.
//
// ❌ import outputs from '../../../../amplify_outputs.json': lo genera el despliegue y no está en
//    git; sin él la app ni compilaría.
// ✅ Dos variables VITE_*. Sin ellas, `authEnabled` es false y la app funciona sin login.
//
// «Mis PDF» necesita además las tres de S3; sin ellas (o sin login) no aparece.
//
// Se configura al IMPORTAR (una vez, antes de cualquier render o petición), no en un efecto.
import { Amplify } from 'aws-amplify'

const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID as string | undefined
const userPoolClientId = import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined

export const authEnabled = Boolean(userPoolId && userPoolClientId)

// El Identity Pool cambia el token de Cognito por credenciales temporales de AWS (para S3).
const identityPoolId = import.meta.env.VITE_COGNITO_IDENTITY_POOL_ID as string | undefined
const bucket = import.meta.env.VITE_S3_BUCKET as string | undefined
const region = import.meta.env.VITE_S3_REGION as string | undefined
const storage = authEnabled && identityPoolId && bucket && region ? { identityPoolId, bucket, region } : null

export const storageEnabled = storage !== null

/** Entrada de localStorage donde Amplify anota quién tiene la sesión (la comparten las pestañas). */
export const lastUserKey = `CognitoIdentityServiceProvider.${userPoolClientId}.LastAuthUser`

if (userPoolId && userPoolClientId) {
  const cognito = { userPoolId, userPoolClientId, loginWith: { email: true } }
  // Una sola llamada: otro `configure` REEMPLAZA la configuración, no la completa.
  Amplify.configure(
    storage
      ? {
          Auth: { Cognito: { ...cognito, identityPoolId: storage.identityPoolId } },
          Storage: { S3: { bucket: storage.bucket, region: storage.region } },
        }
      : { Auth: { Cognito: cognito } },
  )
}
