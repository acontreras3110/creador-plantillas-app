// Página del editor: decide QUÉ plantilla se edita y la carga desde la API.
//
// 🔑 `key` = identidad de la "sesión de edición".
//   El workspace guarda su propio estado (html, nombre, vista, deshacer...) e inicializa
//   con `initial` SOLO en el primer render (useState(initial) ignora cambios posteriores).
//   ❌ useEffect(() => setHtml(initial.html), [initial])  -> render extra con datos viejos,
//      y hay que acordarse de resetear CADA estado (nombre, required, vista...).
//   ✅ key distinta -> React DESMONTA el workspace viejo y monta uno nuevo: todo el estado
//      local vuelve a empezar desde `initial`. Un cambio de key = "es otro componente".
//
// `session.n` cambia en cada apertura: así "Nueva" sobre una nueva también reinicia.
//
// Paso 5 · Pestañas Editor / Rellenar.
//   ❌ {tab === 'edit' ? <Editor/> : <Formulario/>}  -> cambiar de pestaña DESMONTA el otro:
//      se pierden los cambios sin guardar del editor (y lo escrito en el formulario).
//   ✅ Ambos montados; el inactivo se oculta con el atributo `hidden`. El estado sigue vivo.
import { useState, type ReactNode } from 'react'
import { FillTemplate } from '../fill/FillTemplate'
import { HtmlTemplateWorkspace, type TemplateDraft } from '../html-template/HtmlTemplateWorkspace'
import { BLANK_TEMPLATE } from '../html-template/blankTemplate'
import type { LocalDocument } from '../local/localFolder'
import { UtilitiesPage } from '../utilities/UtilitiesPage'
import { useTemplate } from './queries'
import { Icon } from '../../lib/Icon'

const NEW_DRAFT: TemplateDraft = { name: '', folder: '', html: BLANK_TEMPLATE, variables: [] }

// `headerEnd`: lo que va al final de la cabecera (estado de la API, tema). La cabecera se pinta
// aquí porque las pestañas comparten su fila y su estado (`tab`) vive en este componente.
export function TemplateEditorPage({ headerEnd }: { headerEnd: ReactNode }) {
  // Origen del documento: la base (`id`), un archivo (`local`) o ninguno todavía (nueva).
  // ❌ Un id y aparte "el archivo abierto": podían quedar los dos y «Guardar» pisar la plantilla.
  // ✅ Se fijan juntos: un documento local SIEMPRE lleva id null (nunca hace PUT).
  const [session, setSession] = useState<{ id: number | null; n: number; local?: LocalDocument }>({ id: null, n: 0 })
  const [tab, setTab] = useState<'edit' | 'fill' | 'utils'>('edit')
  const template = useTemplate(session.id)

  // "Abre esta plantilla" (o null = nueva). Siempre vuelve al editor.
  const open = (id: number | null) => {
    setSession((s) => ({ id, n: s.n + 1 }))
    setTab('edit')
  }
  const openLocal = (local: LocalDocument) => {
    setSession((s) => ({ id: null, n: s.n + 1, local }))
    setTab('edit')
  }

  const saved = session.id !== null ? template.data : undefined

  // Se pinta en TODOS los retornos (cargando, error y normal).
  const header = (
    <header className="app-header">
      <h1>Plantillas</h1>
      <nav className="page-tabs" aria-label="Modo">
        <button type="button" aria-pressed={tab === 'edit'} onClick={() => setTab('edit')}>
          <Icon name="edit" /> Editar<span className="tab-extra"> plantilla</span>
        </button>
        <button
          type="button"
          aria-pressed={tab === 'fill'}
          onClick={() => setTab('fill')}
          disabled={!saved}
          title={
            saved
              ? undefined
              : session.local
                ? 'Sube la plantilla local a la base de datos para rellenarla'
                : 'Guarda la plantilla para poder rellenarla'
          }
        >
          <Icon name="form" /> Rellenar<span className="tab-extra"> formulario</span>
        </button>
        <button type="button" aria-pressed={tab === 'utils'} onClick={() => setTab('utils')}>
          <Icon name="tools" /> Utilidades
        </button>
      </nav>
      <div className="header-end">{headerEnd}</div>
    </header>
  )

  // Estados de la query del detalle. (Con id null la query está deshabilitada: se salta.)
  if (session.id !== null && template.isPending) {
    return (
      <>
        {header}
        <p className="muted">Cargando plantilla…</p>
      </>
    )
  }
  if (session.id !== null && template.isError) {
    return (
      <>
        {header}
        <p className="error">
          <Icon name="warning" /> No se pudo cargar la plantilla: {template.error.message}{' '}
          <button type="button" onClick={() => open(null)}>
            Empezar una nueva
          </button>
        </p>
      </>
    )
  }

  const initial = session.id !== null && template.data ? template.data : (session.local?.draft ?? NEW_DRAFT)

  return (
    <>
      {header}

      <div hidden={tab !== 'edit'}>
        <HtmlTemplateWorkspace
          key={`${session.id ?? (session.local ? 'local' : 'new')}-${session.n}`}
          templateId={session.id}
          local={session.local}
          initial={initial}
          onOpen={open}
          onOpenLocal={openLocal}
        />
      </div>
      {/* Siempre montada (oculta): conserva archivos y resultado al cambiar de pestaña. */}
      <div hidden={tab !== 'utils'}>
        <UtilitiesPage />
      </div>
      {saved && (
        <div hidden={tab !== 'fill'}>
          <FillTemplate key={saved.id} template={saved} active={tab === 'fill'} />
        </div>
      )}
    </>
  )
}
