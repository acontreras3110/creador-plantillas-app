// Puerta de entrada: sin sesión, la pantalla de Amplify; con sesión, la app.
//
//   Cognito (localStorage) --Hub/storage--> userId --key--> <UserSession> + QueryClient propio
//
// 🔑 La caché de TanStack Query es de UN usuario. Con una sola para todos, al entrar otro se verían
//    las plantillas del anterior mientras llegan las suyas (las query keys no dicen de quién son).
//    ❌ useEffect(() => queryClient.clear(), [userId]): el primer render ya pintó datos ajenos.
//    ❌ Meter el userId en cada query key: basta olvidar uno.
//    ✅ key={userId}: otro usuario = otro componente = otro QueryClient, y además se reinician el
//       editor, el formulario y el PDF, que también tenían datos suyos.
//
// Este módulo se carga con `lazy`: sin login no se descarga ni su CSS.
import { useEffect, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Authenticator, ThemeProvider, defaultDarkModeOverride, translations, type Theme } from '@aws-amplify/ui-react'
import { getCurrentUser } from 'aws-amplify/auth'
import { Hub, I18n } from 'aws-amplify/utils'
import { useTheme } from '../../lib/theme'
import { lastUserKey } from './config'

// Solo el CSS de las piezas del Authenticator. ❌ '@aws-amplify/ui-react/styles.css': trae un reset
// global (body, *, input, button) que cambiaría los estilos de toda la app.
import '@aws-amplify/ui-react/styles/base.css'
import '@aws-amplify/ui-react/styles/flex.css'
import '@aws-amplify/ui-react/styles/text.css'
import '@aws-amplify/ui-react/styles/button.css'
import '@aws-amplify/ui-react/styles/fieldMessages.css'
import '@aws-amplify/ui-react/styles/heading.css'
import '@aws-amplify/ui-react/styles/icon.css'
import '@aws-amplify/ui-react/styles/input.css'
import '@aws-amplify/ui-react/styles/image.css'
import '@aws-amplify/ui-react/styles/link.css'
import '@aws-amplify/ui-react/styles/loader.css'
import '@aws-amplify/ui-react/styles/alert.css'
import '@aws-amplify/ui-react/styles/authenticator.css'
import '@aws-amplify/ui-react/styles/divider.css'
import '@aws-amplify/ui-react/styles/checkbox.css'
import '@aws-amplify/ui-react/styles/checkboxField.css'
import '@aws-amplify/ui-react/styles/field.css'
import '@aws-amplify/ui-react/styles/fieldGroup.css'
import '@aws-amplify/ui-react/styles/fieldset.css'
import '@aws-amplify/ui-react/styles/message.css'
import '@aws-amplify/ui-react/styles/passwordField.css'
import '@aws-amplify/ui-react/styles/phoneNumberField.css'
import '@aws-amplify/ui-react/styles/radio.css'
import '@aws-amplify/ui-react/styles/radioGroupField.css'
import '@aws-amplify/ui-react/styles/select.css'
import '@aws-amplify/ui-react/styles/selectField.css'
import '@aws-amplify/ui-react/styles/tabs.css'
import '@aws-amplify/ui-react/styles/textField.css'
import '@aws-amplify/ui-react/styles/fieldModifiers.css'
import '@aws-amplify/ui-react/styles/visuallyHidden.css'
import './auth.css'

I18n.putVocabularies(translations)
I18n.setLanguage('es')

// Fuera del componente: identidad estable. El modo oscuro sigue al de la app (`colorMode`).
const amplifyTheme: Theme = { name: 'plantillas', overrides: [defaultDarkModeOverride] }

/**
 * Quién tiene la sesión: `undefined` = aún no se sabe, `null` = nadie.
 *
 * La sesión vive FUERA de React (Amplify + localStorage): aquí un efecto sí es lo correcto, porque
 * es una suscripción (no una carga de datos) y devuelve su limpieza.
 */
function useUserId() {
  const [userId, setUserId] = useState<string | null>()

  useEffect(() => {
    // Carrera: dos comprobaciones seguidas pueden resolverse al revés. Solo cuenta la última.
    let latest = 0
    const check = () => {
      const turn = ++latest
      void getCurrentUser()
        .then((user) => user.userId, () => null)
        .then((id) => {
          if (turn === latest) setUserId(id)
        })
    }
    check()
    // Entrar, salir o sesión caducada en ESTA pestaña.
    const stopHub = Hub.listen('auth', check)
    // Los eventos de Hub no cruzan pestañas: si en otra entran con otra cuenta, aquí se seguiría
    // viendo lo de antes pero pidiendo con el token nuevo.
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === lastUserKey) check()
    }
    window.addEventListener('storage', onStorage)
    return () => {
      latest++ // ignora lo que aún esté en vuelo
      stopHub()
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  return userId
}

function UserSession({ children }: { children: ReactNode }) {
  // useState con función: uno por montaje. ❌ new QueryClient() en el cuerpo: uno por render.
  const [queryClient] = useState(() => new QueryClient())
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

export function AuthGate({ children }: { children: ReactNode }) {
  const userId = useUserId()
  const theme = useTheme()

  if (userId === undefined) return <p className="auth-gate muted">Cargando sesión…</p>
  if (userId === null) {
    return (
      <ThemeProvider theme={amplifyTheme} colorMode={theme}>
        <div className="auth-gate">
          <h1>Plantillas</h1>
          {/* Sin «Crear cuenta»: el registro está cerrado en Cognito (amplify/backend.ts). Ocultarlo no
              es la protección; solo evita ofrecer algo que fallaría. */}
          <Authenticator loginMechanisms={['email']} hideSignUp />
        </div>
      </ThemeProvider>
    )
  }
  return <UserSession key={userId}>{children}</UserSession>
}
