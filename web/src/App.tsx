// App: cabecera + editor de plantillas (cargar/guardar en la API desde el paso 4).
//
// Un solo editor para todo: el HTML de la plantilla se edita SIN código (vista Diseño,
// directamente sobre el documento) o CON código (vista Código), y ambos se sincronizan.
// (El editor TipTap de los pasos 2 y 3 se retiró: no respetaba documentos maquetados.
//  Sigue en el historial de git como referencia.)
import { TemplateEditorPage } from './feature/templates/TemplateEditorPage'
import { ApiStatus } from './feature/health/ApiStatus'
import { authEnabled } from './feature/auth/config'
import { SignOutButton } from './feature/auth/SignOutButton'
import { setTheme, useTheme } from './lib/theme'
import { Icon } from './lib/Icon'

function App() {
  const theme = useTheme()

  return (
    <main className="app app-html">
      <TemplateEditorPage
        headerEnd={
          <>
            <ApiStatus />
            <button type="button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} /> {theme === 'dark' ? 'Claro' : 'Oscuro'}
            </button>
            {authEnabled && <SignOutButton />}
          </>
        }
      />
    </main>
  )
}

export default App
