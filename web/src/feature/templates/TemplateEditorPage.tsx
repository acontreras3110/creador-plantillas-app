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
import { useMemo, useState, type ReactNode } from 'react'
import { databaseSource, localSource } from '../fill/fillSource'
import { FillTemplate } from '../fill/FillTemplate'
import { HtmlTemplateWorkspace, type TemplateDraft } from '../html-template/HtmlTemplateWorkspace'
import { BLANK_TEMPLATE } from '../html-template/blankTemplate'
import type { LocalDocument } from '../local/localFolder'
import { UtilitiesPage } from '../utilities/UtilitiesPage'
import { storageEnabled } from '../auth/config'
import { MyPdfsPage } from '../pdfs/MyPdfsPage'
import { useTemplate } from './queries'
import { Icon } from '../../lib/Icon'

const NEW_DRAFT: TemplateDraft = { name: '', folder: '', html: BLANK_TEMPLATE, variables: [] }

// `headerEnd`: lo que va al final de la cabecera (estado de la API, menú de usuario). La cabecera se pinta
// aquí porque las pestañas comparten su fila y su estado (`tab`) vive en este componente.
// ❌ Subir `tab` a App solo para que el menú abra «Mis PDF» (App pasaría a saber de pestañas).
// ✅ `headerEnd` es una función: este componente le entrega lo que necesita (abrir «Mis PDF» y si está activo).
export type HeaderEndApi = { openPdfs: () => void; pdfsActive: boolean }

export function TemplateEditorPage({ headerEnd }: { headerEnd: (api: HeaderEndApi) => ReactNode }) {
  // Origen del documento: la base (`id`), un archivo (`local`) o ninguno todavía (nueva).
  // ❌ Un id y aparte "el archivo abierto": podían quedar los dos y «Guardar» pisar la plantilla.
  // ✅ Se fijan juntos: un documento local SIEMPRE lleva id null (nunca hace PUT).
  // `rev` cuenta los guardados del archivo: la sesión (y el editor) sigue siendo la misma, pero el
  // formulario sabe que hay una versión nueva. ❌ Cambiar `n` al guardar: remontaría el editor.
  const [session, setSession] = useState<{ id: number | null; n: number; local?: LocalDocument & { rev: number }; edits?: TemplateDraft }>({
    id: null,
    n: 0,
  })
  const [tab, setTab] = useState<'edit' | 'fill' | 'pdfs' | 'utils'>('edit')
  const template = useTemplate(session.id)

  // "Abre esta plantilla" (o null = nueva). Siempre vuelve al editor.
  const open = (id: number | null) => {
    setSession((s) => ({ id, n: s.n + 1 }))
    setTab('edit')
  }
  const openLocal = (local: LocalDocument, edits?: TemplateDraft) => {
    setSession((s) => ({ id: null, n: s.n + 1, local: { ...local, rev: 0 }, edits }))
    setTab('edit')
  }
  const localSaved = ({ draft, metaText }: Pick<LocalDocument, 'draft' | 'metaText'>) =>
    setSession((s) => (s.local ? { ...s, local: { ...s.local, draft, metaText, rev: s.local.rev + 1 } } : s))

  // Lo que se rellena: la plantilla de la base o el archivo local, siempre la versión guardada.
  // Derivado y memorizado: analizar el HTML en cada render sería caro.
  const fill = useMemo(() => {
    if (session.local) return localSource(session.local, `${session.n}.${session.local.rev}`)
    return session.id !== null && template.data ? databaseSource(template.data) : null
  }, [session, template.data])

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
          disabled={!fill}
          title={fill ? undefined : 'Guarda la plantilla para poder rellenarla'}
        >
          <Icon name="form" /> Rellenar<span className="tab-extra"> formulario</span>
        </button>
        <button type="button" aria-pressed={tab === 'utils'} onClick={() => setTab('utils')}>
          <Icon name="tools" /> Utilidades
        </button>
      </nav>
      <div className="header-end">{headerEnd({ openPdfs: () => setTab('pdfs'), pdfsActive: tab === 'pdfs' })}</div>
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
          edits={session.edits}
          onOpen={open}
          onOpenLocal={openLocal}
          onLocalSaved={localSaved}
        />
      </div>
      {storageEnabled && (
        <div hidden={tab !== 'pdfs'}>
          {/* active: la lista solo se pide al abrir la pestaña. */}
          <MyPdfsPage active={tab === 'pdfs'} />
        </div>
      )}
      {/* Siempre montada (oculta): conserva archivos y resultado al cambiar de pestaña. */}
      <div hidden={tab !== 'utils'}>
        <UtilitiesPage />
      </div>
      {fill && (
        <div hidden={tab !== 'fill'}>
          {/* key = documento (no versión): guardar no pierde el PDF ya generado. */}
          <FillTemplate
            key={fill.id ?? `local-${session.n}`}
            source={fill}
            origin={session.local ? `${session.local.folder.handle.name}/${session.local.fileName}` : null}
            active={tab === 'fill'}
          />
        </div>
      )}
    </>
  )
}
