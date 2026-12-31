// Editor de plantillas: UN solo HTML, varias formas de verlo/editarlo.
//
//   [ Diseño ]      editar el documento real sin código (iframe editable)
//   [ Código ]      editar el HTML (CodeMirror)
//   [ Dividido ]    código + diseño a la vez, sincronizados
//   [ Vista previa] cómo queda al rellenarlo (listas expandidas, condiciones marcadas)
//
// 🔑 Fuente de verdad ÚNICA = `html` (useState aquí). Diseño y Código son dos "ventanas"
//    que lo leen y lo modifican; todo lo demás (variables, vista previa) es DERIVADO.
//
//   DesignEditor ──onChange(html)──┐
//   CodeMirror   ──onChange(html)──┼──▶ setHtml ──▶ analyzeTemplate ──▶ panel de variables
//   Importar     ──setHtml─────────┘             └─▶ renderPreview   ──▶ vista previa
//
// Paso 4 · Guardar/cargar: este componente recibe `initial` (lo que hay en la API) y guarda
// una copia como BASE (`saved`). "Sin guardar" = el borrador actual ≠ la base. DERIVADO.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import CodeMirror, { type EditorView } from '@uiw/react-codemirror'
import { html as htmlLanguage } from '@codemirror/lang-html'
import { analyzeTemplate, type DetectedVariable } from './analyze'
import { findCodeTarget, isBlockSnippet, UNSAFE_INSERT } from './blockInsert'
import { DesignEditor, type DesignEditorHandle } from './DesignEditor'
import { DocumentPreview } from './DocumentPreview'
import { HtmlVariablePanel } from './HtmlVariablePanel'
import { addPart, hasPart, removePart } from './headerFooter'
import { ExternalImagesWarning, ImageButton } from './ImageTools'
import { findExternalImages, imageTag, MAX_TEMPLATE_CHARS, replaceImageUrl } from './images'
import { ImportDocumentButton } from './ImportDocumentButton'
import { ImportHtmlDialog, type ImportMode } from './ImportHtmlDialog'
import { InsertMenu } from './InsertMenu'
import { readMargins, writeMargins } from './margins'
import { readPageSize, writePageSize } from './pageSize'
import { renderPreview } from './preview'
import { readWatermark, writeWatermark } from './watermark'
import { LocalFolderBar } from '../local/LocalFolderBar'
import { htmlFileName, supportsLocalFolders, type LocalDocument, type LocalSource } from '../local/localFolder'
import { useFolderAction, useFolderPermission, useLocalFolder, useOpenLocal, useSaveLocal } from '../local/queries'
import { labelFromKey } from '../template/types'
import { useTheme } from '../../lib/theme'
import type { TemplateInput } from '../templates/api'
import { toPath, toText } from '../templates/folders'
import { useDeleteTemplate, useSaveTemplate } from '../templates/queries'
import { TemplateBar } from '../templates/TemplateBar'
import type { Destination } from '../templates/SaveDestination'
import { Icon, type IconName } from '../../lib/Icon'

/** Lo que se edita (y se guarda) de una plantilla. Un `Template` de la API también encaja. */
export type TemplateDraft = TemplateInput

type HtmlTemplateWorkspaceProps = {
  templateId: number | null // null = aún no existe en la API
  local?: LocalDocument //       abierto desde un archivo (entonces templateId es null)
  initial: TemplateDraft //      solo se lee al MONTAR (el padre usa `key` para reiniciar)
  edits?: TemplateDraft //        lo que se estaba editando y NO llegó al disco («Guardar como»)
  onOpen: (id: number | null) => void
  onOpenLocal: (document: LocalDocument, edits?: TemplateDraft) => void
  /** Se guardó el archivo abierto: el formulario de «Rellenar» debe usar esta versión. */
  onLocalSaved: (saved: Pick<LocalDocument, 'draft' | 'metaText'>) => void
}

const requiredMap = (d: TemplateDraft) => Object.fromEntries(d.variables.map((v) => [v.key, v.required]))

type View = 'design' | 'code' | 'split' | 'preview'

const VIEWS: { value: View; label: string; icon: IconName }[] = [
  { value: 'design', label: 'Diseño', icon: 'edit' },
  { value: 'code', label: 'Código', icon: 'code' },
  { value: 'split', label: 'Dividido', icon: 'split' },
  { value: 'preview', label: 'Vista previa', icon: 'eye' },
]

// Extensiones de CodeMirror creadas UNA vez (fuera del componente): si se crearan en
// cada render, CodeMirror se reconfiguraría a cada tecla.
const codeExtensions = [htmlLanguage()]
// Último destino elegido para los documentos nuevos.
const DESTINATION_KEY = 'storage-destination'

export function HtmlTemplateWorkspace({ templateId, local, initial, edits, onOpen, onOpenLocal, onLocalSaved }: HtmlTemplateWorkspaceProps) {
  const start = edits ?? initial // lo que se ve al montar; la BASE siempre es `initial`
  // Estado inicial desde la prop: useState solo usa `initial` en el PRIMER render.
  const [name, setName] = useState(start.name)
  // Se guarda lo que se escribe ("a > b"); la ruta ("a/b") se DERIVA con toPath.
  const [folder, setFolder] = useState(() => toText(start.folder ?? ''))
  const [html, setHtml] = useState(start.html)
  const [view, setView] = useState<View>('design')
  // Única configuración que no sale del HTML: obligatoria/opcional por clave.
  const [requiredByKey, setRequiredByKey] = useState<Record<string, boolean>>(() => requiredMap(start))
  // BASE = última versión que la API confirmó. Comparar contra ella da "sin guardar".
  const [saved, setSaved] = useState(initial)
  // Texto escrito en Diseño que aún no llegó a `html` (debounce): también es "sin guardar".
  const [designPending, setDesignPending] = useState(false)

  const theme = useTheme()
  const save = useSaveTemplate()
  const remove = useDeleteTemplate()
  const localFolder = useLocalFolder()
  const folderAction = useFolderAction()
  // Un documento abierto empieza apuntando a SU origen (así «Guardar» no lo manda a otro sitio
  // sin querer). Uno nuevo usa lo último que elegiste.
  const [destination, setDestination] = useState<Destination>(() => {
    if (local) return 'local'
    if (templateId !== null || !supportsLocalFolders()) return 'db'
    return localStorage.getItem(DESTINATION_KEY) === 'local' ? 'local' : 'db'
  })
  const openFile = useOpenLocal()
  const saveFile = useSaveLocal()

  // Instancias de los dos editores, para "insertar en el cursor" desde el panel.
  const codeViewRef = useRef<EditorView | null>(null)
  const designRef = useRef<DesignEditorHandle>(null)
  // ¿Cuál se usó por última vez? (en la vista dividida decide dónde insertar).
  // Ref y no estado: no hace falta re-renderizar al cambiar el foco.
  const lastFocusedRef = useRef<'design' | 'code'>('design')

  // useDeferredValue: análisis + vista previa (caros) con un valor "diferido";
  // escribir en cualquiera de los editores no se traba.
  const deferredHtml = useDeferredValue(html)
  const analysis = useMemo(() => analyzeTemplate(deferredHtml), [deferredHtml])

  // Si el HTML está a medio escribir ({{#if}} sin cerrar) se mantienen las últimas
  // variables válidas (setState condicional durante el render: converge en 1 paso).
  const [lastVariables, setLastVariables] = useState<DetectedVariable[]>([])
  if (analysis.ok && analysis.variables !== lastVariables) {
    setLastVariables(analysis.variables)
  }
  const variables = analysis.ok ? analysis.variables : lastVariables

  // También DERIVADO del html: al sustituir la imagen, el aviso desaparece solo.
  const externalImages = useMemo(() => findExternalImages(deferredHtml), [deferredHtml])

  const watermark = useMemo(() => readWatermark(html), [html]) // DERIVADO
  const margins = useMemo(() => readMargins(html), [html]) // DERIVADO

  // La vista previa solo se calcula si se está mostrando.
  const preview = useMemo(
    () => (view === 'preview' ? renderPreview(deferredHtml, variables) : null),
    [view, deferredHtml, variables],
  )

  // La API rechazaría una plantilla más grande: avisar aquí, con un motivo claro.
  const tooBig = html.length > MAX_TEMPLATE_CHARS
  const error = tooBig
    ? 'La plantilla es demasiado grande para guardarla (máx. 3 MB). Quita o reduce imágenes.'
    : !analysis.ok ? analysis.error : preview && !preview.ok ? preview.error : null

  // ---------- Cambios sin guardar (DERIVADO, nada de setIsDirty) ----------
  const isRequired = (key: string) => requiredByKey[key] ?? true
  const savedRequired = requiredMap(saved)
  const isDirty =
    designPending ||
    name !== saved.name ||
    toPath(folder) !== (saved.folder ?? '') ||
    html !== saved.html ||
    variables.some((v) => isRequired(v.key) !== (savedRequired[v.key] ?? true))

  // Avisar al cerrar/recargar la pestaña con cambios. useEffect = SINCRONIZAR con algo
  // externo (window). Solo se registra mientras haya cambios; el cleanup lo quita.
  useEffect(() => {
    if (!isDirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isDirty])

  // Todo cambio que no viene de los editores (panel, imágenes, servidor) pasa por aquí.
  // ❌ setHtml directo con texto pendiente en Diseño: uno de los dos cambios se perdía.
  // ✅ Primero flush (hace su setHtml) y luego el cambio con updater, que ya recibe lo escrito.
  function editHtml(change: (now: string) => string) {
    designRef.current?.flush()
    setHtml(change)
  }

  // Importar: documento NUEVO. Lo pendiente del anterior se descarta.
  function replaceHtml(next: string) {
    designRef.current?.replace(next)
    setHtml(next)
  }

  function canDiscard() {
    designRef.current?.flush() // si cancelas el aviso, lo escrito ya está en `html`
    return !isDirty || window.confirm('Hay cambios sin guardar. ¿Descartarlos?')
  }

  function guardedOpen(id: number | null) {
    if (id === templateId && id !== null) return
    if (canDiscard()) onOpen(id)
  }

  function guardedOpenLocal(source: LocalSource) {
    if (local && source.folder.id === local.folder.id && source.fileName === local.fileName) return
    if (canDiscard()) openFile.mutate(source, { onSuccess: (document) => onOpenLocal(document) })
  }

  /** Lo que se guarda AHORA (en la base o en un archivo); null = Handlebars a medio escribir. */
  function currentDraft(): TemplateInput | null {
    // ❌ `html` a secas: no incluye lo escrito en Diseño hace menos de 300 ms.
    const latest = designRef.current?.flush() ?? html
    // ❌ Usar `variables` (del valor DIFERIDO): puede ir 1 tecla por detrás del html.
    // ✅ Analizar el html ACTUAL en el momento de guardar (evento = valor fresco).
    const current = analyzeTemplate(latest)
    if (!current.ok) return null
    const labels = Object.fromEntries(saved.variables.map((v) => [v.key, v.label]))
    return {
      name: name.trim(),
      folder: toPath(folder),
      html: latest,
      variables: current.variables.map((v) => ({
        key: v.key,
        label: labels[v.key] ?? labelFromKey(v.key),
        required: isRequired(v.key),
      })),
    }
  }

  /** Base de datos: PUT si vino de ella; POST si es nueva o se sube desde un archivo. */
  function saveToDatabase() {
    const input = currentDraft()
    if (!input) return
    save.mutate(
      { id: templateId, input },
      {
        onSuccess: (result) => {
          if (templateId === null) {
            onOpen(result.id) // nueva -> ya tiene id: abrirla (la caché ya tiene el detalle)
            return
          }
          setSaved(result) // nueva BASE = lo que confirmó el servidor
          // El servidor pudo quitar <script>/on*: mostrar lo REALMENTE guardado...
          // ...pero solo si no seguiste escribiendo mientras viajaba la petición.
          // Updater funcional: recibe el html ACTUAL (no el del closure, que es viejo).
          editHtml((now) => (now === input.html ? result.html : now))
          setName((now) => (now === input.name ? result.name : now))
        },
      },
    )
  }

  /** El mismo archivo que se abrió. Nunca llega a la API. */
  function saveToFile(source: LocalSource) {
    const draft = currentDraft()
    if (!draft) return
    saveFile.mutate(
      {
        folder: source.folder,
        fileName: source.fileName,
        draft,
        expected: saved.html,
        expectedMeta: local?.metaText ?? null,
        confirm: (message) => window.confirm(message),
      },
      {
        onSuccess: (written) => {
          if (!written) return
          // BASE = lo que hay en disco; si se conservó el .json, sus diferencias quedan «sin guardar».
          onLocalSaved({ draft: written.saved, metaText: written.metaText })
          setSaved(written.saved)
          if (written.saved === draft) setName((now) => (now.trim() === draft.name ? draft.name : now))
        },
      },
    )
  }

  /** Archivo NUEVO en la carpeta. */
  function saveAsFile() {
    const target = localFolder.data
    const draft = currentDraft()
    if (!target || !draft) return
    const typed = window.prompt(`Nombre del archivo en la carpeta «${target.handle.name}»`, htmlFileName(draft.name))
    if (typed === null) return
    const fileName = htmlFileName(typed)
    saveFile.mutate(
      { folder: target, fileName, draft, expected: null, expectedMeta: null, confirm: (message) => window.confirm(message) },
      {
        onSuccess: (written) => {
          // Se pasa a trabajar con el archivo. La plantilla de la base (si la había) no cambia.
          if (written)
            onOpenLocal(
              { folder: target, fileName, draft: written.saved, metaText: written.metaText },
              written.saved === draft ? undefined : draft,
            )
        },
      },
    )
  }

  // Dos carpetas que pueden no ser la misma: donde «Guardar» escribe (la del archivo abierto) y la
  // elegida ahora (a donde van los archivos NUEVOS y «Guardar como»).
  const documentPermission = useFolderPermission(local?.folder ?? null)
  const saveFolder = local ? local.folder : (localFolder.data ?? null)
  const readyFolder = (local ? documentPermission.data : localFolder.data?.permission) === 'granted'

  function changeDestination(next: Destination) {
    localStorage.setItem(DESTINATION_KEY, next)
    setDestination(next)
  }

  function handleSave() {
    if (destination === 'local') {
      if (local) saveToFile(local)
      else saveAsFile()
    } else if (local) handleUpload()
    else saveToDatabase()
  }

  function handleUpload() {
    designRef.current?.flush()
    const warning = 'Los cambios sin guardar irán a la aplicación, pero el archivo local se quedará sin ellos. ¿Continuar?'
    if (isDirty && !window.confirm(warning)) return
    saveToDatabase()
  }

  function handleDelete() {
    if (templateId === null || !window.confirm(`¿Borrar "${saved.name}"? No se puede deshacer.`)) return
    remove.mutate(templateId, { onSuccess: () => onOpen(null) })
  }

  // Al CREAR (POST) la respuesta llama a onOpen(id): cambia la `key` y se monta otro editor con la versión
  // del servidor. ❌ Lo escrito mientras viaja la petición se perdía. ✅ `inert` bloquea teclado, ratón y foco
  // del subárbol (también el iframe de Diseño y CodeMirror) hasta que responde. Al actualizar no hace falta:
  // ahí ya se conserva lo escrito (ver saveToDatabase).
  const creating = save.isPending && templateId === null

  const showDesign = view === 'design' || view === 'split'
  const showCode = view === 'code' || view === 'split'

  /** Inserta en el cursor. Devuelve null, o el motivo por el que no se pudo. */
  function handleInsert(snippet: string): string | null {
    const target = view === 'split' ? lastFocusedRef.current : view
    if (target === 'design') return designRef.current?.insert(snippet) ?? null
    const cm = codeViewRef.current
    if (target !== 'code' || !cm) return null

    if (!isBlockSnippet(snippet)) cm.dispatch(cm.state.replaceSelection(snippet))
    else {
      // Un bloque (tabla, viñetas) se saca de párrafos, tablas, listas y {{#each}}.
      const selection = cm.state.selection.main
      const place = findCodeTarget(cm.state.doc.toString(), selection.from, selection.to)
      if (!place) return UNSAFE_INSERT
      const moved = place.from !== selection.from && place.from !== selection.to
      const insert = moved ? `\n${snippet}` : snippet
      cm.dispatch({
        changes: { ...place, insert },
        selection: { anchor: place.from + insert.length },
        scrollIntoView: true,
      })
    }
    cm.focus()
    return null
  }

  function handleImport(imported: string, mode: ImportMode): string | null {
    if (mode === 'insert') return handleInsert(imported)
    replaceHtml(imported)
    return null
  }

  return (
    <>
      <TemplateBar
        localCard={
          <LocalFolderBar
            current={local}
            onOpen={guardedOpenLocal}
            openError={openFile.error?.message ?? null}
            folderError={folderAction.error?.message ?? null}
            // Un ÚNICO botón: «Elegir carpeta» siempre que no haya una elegida (p. ej. tras «Olvidar» con un
            // archivo abierto, aunque ese archivo siga con permiso); si no, dar acceso a la carpeta de «Guardar».
            // ❌ `readyFolder` solo: con un archivo abierto seguía true y no quedaba forma de elegir carpeta.
            access={
              !localFolder.data && (readyFolder || !saveFolder)
                ? { label: 'Elegir carpeta', onRequest: () => folderAction.mutate({ type: 'pick' }), disabled: folderAction.isPending }
                : readyFolder || !saveFolder
                  ? undefined
                  : {
                      label: 'Permitir acceso',
                      onRequest: () => folderAction.mutate({ type: 'allow', handle: saveFolder.handle }),
                      disabled: folderAction.isPending,
                    }
            }
          />
        }
        templateId={templateId}
        localPath={local ? `${local.folder.handle.name}/${local.fileName}` : null}
        destination={destination}
        onDestinationChange={changeDestination}
        folderSupported={supportsLocalFolders()}
        onChangeFolder={
          destination === 'local' && localFolder.data ? () => folderAction.mutate({ type: 'pick' }) : undefined
        }
        onForgetFolder={
          destination === 'local' && localFolder.data ? () => folderAction.mutate({ type: 'forget' }) : undefined
        }
        folderBusy={folderAction.isPending}
        onSaveAsFile={
          local && destination === 'local' && localFolder.data?.permission === 'granted' ? saveAsFile : undefined
        }
        saveAsFolderName={localFolder.data?.handle.name ?? null}
        name={name}
        onNameChange={setName}
        folder={folder}
        onFolderChange={setFolder}
        isDirty={isDirty}
        // En un archivo no hace falta nombre ni hay límite de tamaño. Cambiar de destino
        // permite guardar aunque no haya cambios (es llevar el documento al otro sitio).
        canSave={
          analysis.ok &&
          (destination === 'local'
            ? readyFolder && (isDirty || templateId !== null)
            : (isDirty || local !== undefined) && name.trim() !== '' && !tooBig)
        }
        blockedReason={
          !analysis.ok
            ? 'Corrige los errores de la plantilla para guardarla.'
            : destination === 'local'
              ? readyFolder
                ? null
                : 'Elige una carpeta o permite el acceso para guardar.'
              : tooBig
                ? 'La plantilla es demasiado grande para guardarla.'
                : name.trim() === ''
                  ? templateId === null && !local
                    ? 'Escribe un nombre para crear la plantilla y poder rellenarla.'
                    : 'Escribe un nombre para guardar.'
                  : null
        }
        isSaving={save.isPending || saveFile.isPending}
        saveError={
          save.error?.message ?? saveFile.error?.message ?? remove.error?.message ?? null
        }
        onSave={handleSave}
        onOpen={guardedOpen}
        onDelete={handleDelete}
        isDeleting={remove.isPending}
      />
      {creating && (
        <p className="muted" role="status">
          Guardando… la edición se bloquea hasta que termine.
        </p>
      )}
      <div className="html-workspace" inert={creating}>
        <HtmlVariablePanel
          variables={variables}
          isRequired={isRequired}
          onToggleRequired={(key) => setRequiredByKey((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }))}
          onInsert={handleInsert}
          insertDisabled={view === 'preview'}
          pageSize={readPageSize(html)}
          onPageSizeChange={(next) => editHtml((now) => writePageSize(now, next))}
          margins={margins}
          onMarginsChange={(next) => editHtml((now) => writeMargins(now, next))}
          watermark={watermark}
          onWatermarkChange={(next) => editHtml((now) => writeWatermark(now, next))}
          hasHeader={hasPart(html, 'header')}
          hasFooter={hasPart(html, 'footer')}
          onTogglePart={(part) => editHtml((now) => (hasPart(now, part) ? removePart(now, part) : addPart(now, part)))}
        />

        <section className="editor-area">
          <div className="section-header">
            <nav className="view-tabs" aria-label="Vista">
              {VIEWS.map((v) => (
                <button key={v.value} type="button" aria-pressed={view === v.value} onClick={() => setView(v.value)}>
                  <Icon name={v.icon} /> {v.label}
                </button>
              ))}
            </nav>
            <div className="section-actions">
              <InsertMenu>
                <ImageButton
                  label={
                    <>
                      <Icon name="image" /> Imagen
                    </>
                  }
                  disabled={view === 'preview'}
                  onPick={(dataUrl, fileName) => handleInsert(imageTag(dataUrl, fileName))}
                />
                <ImportDocumentButton
                  onImport={(imported, fileName) => {
                    replaceHtml(imported)
                    setName((now) => now || fileName.slice(0, 150))
                  }}
                />
                <ImportHtmlDialog
                  onImport={handleImport}
                  hint="El HTML se conserva tal cual (estilos, clases, Handlebars). Los <script> no se ejecutan."
                />
              </InsertMenu>
            </div>
          </div>
          {error && <p className="error code-error"><Icon name="warning" /> {error}</p>}
          <ExternalImagesWarning
            urls={externalImages}
            onReplace={(url, dataUrl) => editHtml((now) => replaceImageUrl(now, url, dataUrl))}
          />

          <div className={`editor-panes ${view === 'split' ? 'split' : ''}`}>
            {showCode && (
              <div className="code-pane" onFocus={() => (lastFocusedRef.current = 'code')}>
                {/* CodeMirror "controlado" (value + onChange): la librería aplica solo la
                    diferencia, así que el cursor no salta aunque `html` cambie desde Diseño. */}
                <CodeMirror
                  value={html}
                  onChange={setHtml}
                  extensions={codeExtensions}
                  theme={theme}
                  height="calc(100vh - 190px)"
                  onCreateEditor={(cmView) => {
                    codeViewRef.current = cmView
                  }}
                />
              </div>
            )}
            {showDesign && (
              <DesignEditor
                ref={designRef}
                html={html}
                onChange={setHtml}
                onPendingChange={setDesignPending}
                onFocus={() => (lastFocusedRef.current = 'design')}
              />
            )}
            {view === 'preview' && preview?.ok && <DocumentPreview html={preview.html} />}
          </div>
        </section>
      </div>
    </>
  )
}
