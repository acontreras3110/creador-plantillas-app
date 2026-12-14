// Barra de plantilla: abrir una guardada (árbol de secciones), sección, nombre, guardar, borrar, "● sin guardar".
//
// Casi todo llega por PROPS (lo decide el workspace, que tiene el borrador). Lo único que
// pide por su cuenta es la LISTA de plantillas: solo esta barra la usa -> la query vive
// aquí (colocation). Si otro componente la necesitara, useTemplates() devuelve la MISMA
// caché: no se duplica la petición.
import { useState, type ReactNode } from 'react'
import { allPaths, buildTree, toText } from './folders'
import { useTemplates } from './queries'
import { TemplatePicker } from './TemplatePicker'
import { Icon } from '../../lib/Icon'

type TemplateBarProps = {
  templateId: number | null // null = nueva (aún no existe en la API)
  name: string
  onNameChange: (name: string) => void
  folder: string // tal como se escribe: "poliza > endoso"
  onFolderChange: (folder: string) => void
  isDirty: boolean
  canSave: boolean
  isSaving: boolean
  saveError: string | null
  onSave: () => void
  onOpen: (id: number | null) => void
  onDelete: () => void
  isDeleting: boolean
  localPath: string | null // "carpeta/archivo.html" si se abrió de un archivo
  destination: Destination // a dónde va el botón principal
  onDestinationChange: (destination: Destination) => void
  folderName: string | null // donde escribe «Guardar»: la del archivo abierto o la elegida
  folderSupported: boolean
  onFolderRequest?: () => void // elegir carpeta o dar permiso, si hace falta
  onSaveAsFile?: () => void // «Guardar como…» de un archivo ya abierto
  saveAsFolderName: string | null // carpeta elegida ahora: ahí va «Guardar como…»
  localBar: ReactNode // sección «Carpeta local», dentro de la parte plegable
}

export type Destination = 'db' | 'local'

// Preferencia del navegador: se recuerda plegada o abierta (la barra se remonta al abrir otra plantilla).
const OPEN_KEY = 'document-bar-open'

export function TemplateBar({
  templateId,
  name,
  onNameChange,
  folder,
  onFolderChange,
  isDirty,
  canSave,
  isSaving,
  saveError,
  onSave,
  onOpen,
  onDelete,
  isDeleting,
  localPath,
  destination,
  onDestinationChange,
  folderName,
  folderSupported,
  onFolderRequest,
  onSaveAsFile,
  saveAsFolderName,
  localBar,
}: TemplateBarProps) {
  const templates = useTemplates()
  const tree = buildTree(templates.data ?? []) // DERIVADO de la lista
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === '1')

  function toggle() {
    localStorage.setItem(OPEN_KEY, open ? '0' : '1')
    setOpen(!open)
  }

  // Origen: dónde está hoy el documento. Destino: a dónde lo mandará el botón principal.
  const origin: Destination | null = localPath ? 'local' : templateId !== null ? 'db' : null
  const action =
    origin === null ? 'Crear' : origin === destination ? 'Guardar' : destination === 'db' ? 'Subir' : 'Guardar en carpeta'
  const hint =
    destination === 'local'
      ? localPath
        ? `Archivo local: ${localPath} · «Guardar» escribe en ese archivo`
        : `«${action}» crea un archivo en la carpeta${templateId === null ? '' : '; la plantilla de la base no cambia'}`
      : localPath
        ? '«Subir» crea una plantilla nueva en la base de datos; el archivo no cambia'
        : templateId === null
          ? 'Documento nuevo · «Crear» lo guarda en la base de datos'
          : 'Base de datos · «Guardar» actualiza la plantilla guardada'

  // Plegada queda UNA fila: destino, nombre, estado y el botón. Los errores, siempre visibles.
  return (
    <div className="template-bar">
      <button type="button" aria-expanded={open} onClick={toggle} title="Abrir plantillas y archivos, sección y carpeta">
        <Icon name="folder" /> Abrir <Icon name={open ? 'chevronDown' : 'chevronRight'} />
      </button>
      <select
        aria-label="Dónde guardar"
        title={hint}
        value={destination}
        onChange={(e) => onDestinationChange(e.target.value as Destination)}
      >
        <option value="db">Base de datos</option>
        <option value="local" disabled={!folderSupported}>
          {folderSupported ? `Carpeta ${folderName ? `«${folderName}»` : 'local'}` : 'Carpeta local (solo Chrome/Edge)'}
        </option>
      </select>
      {onFolderRequest && (
        <button type="button" onClick={onFolderRequest}>
          {folderName ? 'Permitir acceso' : 'Elegir carpeta'}
        </button>
      )}
      <input
        className="template-name"
        aria-label="Nombre de la plantilla"
        placeholder="Nombre de la plantilla"
        value={name}
        maxLength={150}
        onChange={(e) => onNameChange(e.target.value)}
      />

      {/* Estado DERIVADO (nadie hace setIsDirty): se calcula comparando con lo guardado. */}
      <span className={`save-status ${isDirty ? 'dirty' : ''}`}>
        {isSaving ? (
          'Guardando…'
        ) : isDirty ? (
          'Sin guardar' // el punto lo pone el CSS
        ) : templateId === null && !localPath ? null : (
          <>
            <Icon name="check" /> Guardado
          </>
        )}
      </span>

      <button type="button" className="primary" onClick={onSave} disabled={!canSave || isSaving}>
        {action}
      </button>
      {saveError && <span className="error"><Icon name="warning" /> {saveError}</span>}

      {/* hidden y no {open && ...}: la sección local sigue montada (listado y errores intactos). */}
      <div className="bar-extra" hidden={!open}>
      {/* De dónde viene el documento y, por tanto, a dónde va «Guardar». */}
      <p className={`origin ${destination === 'local' ? 'local' : ''}`}><Icon name={destination === 'local' ? 'laptop' : 'database'} /> {hint}</p>
      <TemplatePicker
        tree={tree}
        current={templates.data?.find((t) => t.id === templateId)}
        disabled={templates.isPending}
        onOpen={onOpen}
      />
      {templates.isError && <span className="error"><Icon name="warning" /> {templates.error.message}</span>}

      {/* <datalist>: sugiere las secciones que ya existen, pero deja escribir una nueva. */}
      <input
        className="template-folder"
        aria-label="Sección"
        placeholder="Sección > subsección (opcional)"
        title="Anida niveles separándolos con > (los que quieras). Vacío = sin sección."
        list="template-folders"
        value={folder}
        maxLength={300}
        onChange={(e) => onFolderChange(e.target.value)}
      />
      <datalist id="template-folders">
        {allPaths(tree).map((path) => (
          <option key={path} value={toText(path)} />
        ))}
      </datalist>
      {onSaveAsFile && (
        <button type="button" onClick={onSaveAsFile} disabled={isSaving}>
          Guardar como en «{saveAsFolderName}»…
        </button>
      )}
      {templateId !== null && (
        <button type="button" onClick={onDelete} disabled={isDeleting || isSaving}>
          Borrar
        </button>
      )}
      {localBar}
      </div>
    </div>
  )
}
