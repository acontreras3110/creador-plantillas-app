// Configuración del inicio de sesión (Cognito), desde variables de Vite.
//
// ❌ import outputs from '../../../../amplify_outputs.json': lo genera el despliegue y no está en
//    git; sin él la app ni compilaría.
// ✅ Dos variables VITE_*. Sin ellas, `authEnabled` es false y la app funciona sin login.
//
// Se configura al IMPORTAR (una vez, antes de cualquier render o petición), no en un efecto.
import { Amplify } from 'aws-amplify'

const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID as string | undefined
const userPoolClientId = import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined

export const authEnabled = Boolean(userPoolId && userPoolClientId)

/** Entrada de localStorage donde Amplify anota quién tiene la sesión (la comparten las pestañas). */
export const lastUserKey = `CognitoIdentityServiceProvider.${userPoolClientId}.LastAuthUser`

if (userPoolId && userPoolClientId) {
  Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId, loginWith: { email: true } } } })
}
