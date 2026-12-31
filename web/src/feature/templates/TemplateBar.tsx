// Barra de plantilla en 2 filas: (1) «Mis plantillas», nombre, estado, botón principal y «⋯ Más»;
// (2) dónde se guarda y la categoría.
//
// ❌ Antes: barra plegable («Abrir»), un select «Base de datos / Carpeta local», 4 textos que explicaban lo mismo,
//    botones repetidos y una 3.ª fila solo para la frase de ayuda.
// ✅ Ahora: 2 filas SIEMPRE visibles y con lenguaje claro; lo ocasional en «⋯ Más»; UN solo texto de ayuda
//    (en el `title` del botón principal + oculto para lectores de pantalla).
//
// Casi todo llega por PROPS (lo decide el workspace, que tiene el borrador). Lo único que
// pide por su cuenta es la LISTA de plantillas: solo esta barra la usa -> la query vive
// aquí (colocation). Si otro componente la necesitara, useTemplates() devuelve la MISMA
// caché: no se duplica la petición.
import { useState, type ReactNode } from 'react'
import { allPaths, buildTree, toText } from './folders'
import { useTemplates } from './queries'
import { TemplatePicker } from './TemplatePicker'
import { BarMoreMenu, type MoreMenuItem } from './BarMoreMenu'
import { SaveDestination, type Destination } from './SaveDestination'
import { Icon } from '../../lib/Icon'

type TemplateBarProps = {
  templateId: number | null // null = nueva (aún no existe en la API)
  name: string
  onNameChange: (name: string) => void
  folder: string // categoría tal como se escribe: "poliza > endoso"
  onFolderChange: (folder: string) => void
  isDirty: boolean
  canSave: boolean
  blockedReason: string | null // por qué no se puede guardar (se muestra bajo el botón)
  isSaving: boolean
  saveError: string | null
  onSave: () => void
  onOpen: (id: number | null) => void
  onDelete: () => void
  isDeleting: boolean
  localPath: string | null // "carpeta/archivo.html" si se abrió de un archivo
  destination: Destination // a dónde va el botón principal
  onDestinationChange: (destination: Destination) => void
  folderSupported: boolean
  onSaveAsFile?: () => void // «Guardar como archivo nuevo…» de un archivo ya abierto
  saveAsFolderName: string | null // carpeta elegida ahora: ahí va «Guardar como…»
  onChangeFolder?: () => void // elegir OTRA carpeta (solo con destino carpeta y una ya elegida)
  onForgetFolder?: () => void
  folderBusy: boolean
  localCard: ReactNode // tarjeta «Carpeta»: solo se muestra con destino «carpeta de mi equipo»
}

export function TemplateBar({
  templateId,
  name,
  onNameChange,
  folder,
  onFolderChange,
  isDirty,
  canSave,
  blockedReason,
  isSaving,
  saveError,
  onSave,
  onOpen,
  onDelete,
  isDeleting,
  localPath,
  destination,
  onDestinationChange,
  folderSupported,
  onSaveAsFile,
  saveAsFolderName,
  onChangeFolder,
  onForgetFolder,
  folderBusy,
  localCard,
}: TemplateBarProps) {
  const templates = useTemplates()
  const [showOptions, setShowOptions] = useState(false) // solo se nota en pantalla pequeña
  const tree = buildTree(templates.data ?? []) // DERIVADO de la lista

  // Origen: dónde está hoy el documento. Destino: a dónde lo mandará el botón principal.
  const origin: Destination | null = localPath ? 'local' : templateId !== null ? 'db' : null
  const action =
    origin === null
      ? 'Crear plantilla'
      : origin === destination
        ? 'Guardar cambios'
        : destination === 'db'
          ? 'Guardar también en la aplicación'
          : 'Guardar copia en la carpeta'
  // UN solo texto que explica qué hará el botón (mismos casos que antes, solo cambia la redacción).
  const hint =
    destination === 'local'
      ? localPath
        ? `Estás editando el archivo «${localPath}» de tu carpeta. «${action}» escribe en ese archivo.`
        : `«${action}» crea un archivo nuevo en tu carpeta${templateId === null ? '.' : '; la plantilla guardada en la aplicación no cambia.'}`
      : localPath
        ? `Este archivo no está en la aplicación. «${action}» crea una plantilla nueva; el archivo no cambia.`
        : templateId === null
          ? `Plantilla nueva. «${action}» la guarda en la aplicación.`
          : `Esta plantilla está guardada en la aplicación. «${action}» la actualiza.`

  const menuItems: MoreMenuItem[] = [
    ...(templateId !== null
      ? [
          {
            key: 'delete',
            label: 'Borrar plantilla',
            title: 'Borra esta plantilla de la aplicación (te pediremos confirmar)',
            onSelect: onDelete,
            disabled: isDeleting || isSaving,
          },
        ]
      : []),
    ...(onSaveAsFile
      ? [
          {
            key: 'save-as',
            label: 'Guardar como archivo nuevo…',
            title: `Crea otro archivo .html en la carpeta «${saveAsFolderName}» y sigue trabajando con él`,
            onSelect: onSaveAsFile,
            disabled: isSaving,
          },
        ]
      : []),
    ...(onChangeFolder
      ? [
          {
            key: 'change-folder',
            label: 'Cambiar carpeta…',
            title: 'Elige otra carpeta de tu equipo',
            onSelect: onChangeFolder,
            disabled: folderBusy,
          },
        ]
      : []),
    ...(onForgetFolder
      ? [
          {
            key: 'forget-folder',
            label: 'Olvidar carpeta',
            title: 'La aplicación deja de recordar la carpeta (no borra nada de tu equipo)',
            onSelect: onForgetFolder,
            disabled: folderBusy,
          },
        ]
      : []),
  ]

  return (
    <div className="template-bar">
      {/* Fila principal: siempre visible. */}
      <div className="bar-row">
        <TemplatePicker
          tree={tree}
          current={templates.data?.find((t) => t.id === templateId)}
          disabled={templates.isPending}
          onOpen={onOpen}
        />
        <input
          className="template-name"
          aria-label="Nombre de la plantilla"
          placeholder="Nombre de la plantilla"
          value={name}
          maxLength={150}
          disabled={isSaving && templateId === null} // al crear, lo escrito durante el POST se perdería (ver el workspace)
          onChange={(e) => onNameChange(e.target.value)}
        />

        {/* Estado DERIVADO (nadie hace setIsDirty): se calcula comparando con lo guardado. */}
        <span className={`save-status ${isDirty ? 'dirty' : ''}`} aria-live="polite">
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

        <button
          type="button"
          className="primary"
          onClick={onSave}
          disabled={!canSave || isSaving}
          title={hint}
          aria-describedby="bar-hint"
        >
          {action}
        </button>
        {/* ❌ Antes: <p> con el texto de ayuda = 3.ª fila. ✅ Ahora: mismo texto en el title (ratón) y aquí oculto
            (lector de pantalla, vía aria-describedby): nada ocupa sitio. */}
        <span id="bar-hint" className="sr-only">
          {hint}
        </span>
        <BarMoreMenu items={menuItems} />
      </div>

      {!canSave && !isSaving && blockedReason && <p className="muted save-blocked">{blockedReason}</p>}

      <button
        type="button"
        className="bar-toggle"
        aria-expanded={showOptions}
        aria-controls="bar-options"
        onClick={() => setShowOptions((now) => !now)}
      >
        Se guarda en {destination === 'db' ? 'la aplicación' : 'una carpeta'} · Opciones {showOptions ? '▴' : '▾'}
      </button>

      {/* Segunda línea: dónde se guarda y categoría. */}
      <div id="bar-options" className={`bar-row bar-row-sub${showOptions ? ' open' : ''}`}>
        <SaveDestination value={destination} onChange={onDestinationChange} folderSupported={folderSupported} />
        {/* <datalist>: sugiere las categorías que ya existen, pero deja escribir una nueva. */}
        <label className="category-field">
          <span className="field-label">Categoría (opcional)</span>
          <input
            className="template-folder"
            placeholder="Ej.: Informes > 2026"
            title="Para ordenar tus plantillas, p. ej. Informes > 2026. Puedes anidar niveles con >. Vacío = sin categoría."
            list="template-folders"
            value={folder}
            maxLength={300}
            disabled={isSaving && templateId === null}
            onChange={(e) => onFolderChange(e.target.value)}
          />
        </label>
        <datalist id="template-folders">
          {allPaths(tree).map((path) => (
            <option key={path} value={toText(path)} />
          ))}
        </datalist>
      </div>

      {templates.isError && (
        <span className="error">
          <Icon name="warning" /> {templates.error.message}
        </span>
      )}
      {saveError && (
        <span className="error" role="alert">
          <Icon name="warning" /> {saveError}
        </span>
      )}

      {destination === 'local' && localCard}
    </div>
  )
}
